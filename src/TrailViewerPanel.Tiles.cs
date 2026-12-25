using Microsoft.Web.WebView2.Core;
using QuickLook.Common.Helpers;
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows;

namespace QuickLook.Plugin.TrailViewer;

internal sealed partial class TrailViewerPanel
{
    private void RegisterTileCacheFilters(
        CoreWebView2 core,
        System.Collections.Generic.IReadOnlyList<CustomHostMatcher>? customMatchers)
    {
        foreach (var pattern in TileCache.GetWebResourceFilterPatterns(customMatchers))
        {
            if (_registeredTileFilters.Add(pattern))
                core.AddWebResourceRequestedFilter(pattern, CoreWebView2WebResourceContext.All);
        }
    }

    private void RequestTileCacheStats()
    {
        _ = Task.Run(() => TileCache.Shared.GetStats()).ContinueWith(
            task =>
            {
                if (task.IsCompleted && !task.IsFaulted && !task.IsCanceled && !_disposed)
                {
                    var stats = task.Result;
                    _ = PostToViewerMessageAsync(ViewerMessages.TileCacheStats(stats.TotalBytes, stats.TileCount));
                }
            },
            TaskScheduler.Default);
    }

    private void ClearTileCache()
    {
        _ = Task.Run(() => TileCache.Shared.Clear()).ContinueWith(
            task =>
            {
                if (task.IsCompleted && !task.IsFaulted && !task.IsCanceled && !_disposed)
                {
                    var stats = task.Result;
                    _ = PostToViewerMessageAsync(ViewerMessages.TileCacheCleared(stats.TotalBytes, stats.TileCount));
                }
            },
            TaskScheduler.Default);
    }

    private async Task ProbeNodeAsync(string body)
    {
        var parts = body.Split(new[] { '\t' }, 3);
        if (parts.Length < 3)
            return;

        var id = parts[0];
        if (string.IsNullOrEmpty(id) || id.Length > 80)
            return;

        var timeoutMs = int.TryParse(parts[1], out var parsedTimeout)
            ? parsedTimeout
            : NodeProber.DefaultTimeoutMs;

        string url;
        try
        {
            url = Uri.UnescapeDataString(parts[2]);
        }
        catch (UriFormatException)
        {
            if (!_disposed)
                _ = PostToViewerMessageAsync(ViewerMessages.NodeProbeResult(id, false, 0, "invalid"));
            return;
        }

        try
        {
            var result = await NodeProber.ProbeAsync(
                url, timeoutMs, _customHostMatchers, _lifecycle.Token).ConfigureAwait(false);
            if (!_disposed)
            {
                _ = PostToViewerMessageAsync(ViewerMessages.NodeProbeResult(
                    id, result.Ok, result.ElapsedMs, result.Reason));
            }
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            // Preview closed while probe was in flight.
        }
    }

    private void OnWebResourceRequested(
        object? sender, CoreWebView2WebResourceRequestedEventArgs args)
    {
        var options = _tileCacheOptions;
        var core = _webView?.CoreWebView2;
        if (!options.Enabled || _disposed || core == null) return;
        if (!string.Equals(args.Request.Method, "GET", StringComparison.OrdinalIgnoreCase)) return;
        if (!Uri.TryCreate(args.Request.Uri, UriKind.Absolute, out var uri)) return;
        if (!TileCache.TryBuildKey(uri, _customHostMatchers, out var key)) return;

        var deferral = args.GetDeferral();
        _ = ServeCachedTileAsync(core, args, deferral, uri, key, options);
    }

    private async Task ServeCachedTileAsync(
        CoreWebView2 core,
        CoreWebView2WebResourceRequestedEventArgs args,
        CoreWebView2Deferral deferral,
        Uri uri,
        string key,
        TileCacheOptions options)
    {
        var handedOff = false;
        try
        {
            TileCacheEntry? cached = null;
            var kind = await Task.Run(() => TileCache.Shared.TryRead(key, options, DateTime.UtcNow, out cached));
            if (_disposed) return;

            if (kind == TileLookupKind.Fresh && cached != null)
            {
                args.Response = CreateCachedTileResponse(core.Environment, cached, "hit");
                return;
            }
            if (kind == TileLookupKind.Expired && cached != null)
            {
                if (!TileCache.IsNetworkAvailable())
                {
                    args.Response = CreateCachedTileResponse(core.Environment, cached, "stale");
                    return;
                }
                handedOff = true;
                await RefreshExpiredTileAsync(core, args, deferral, uri, key, cached, options);
            }
        }
        catch (Exception ex) when (IsViewerShutdown(ex) || ex is IOException)
        {
            // Cache read failures or shutdown races fall back to the live network request.
        }
        finally
        {
            if (!handedOff)
            {
                try
                {
                    deferral.Complete();
                }
                catch (Exception ex) when (IsViewerShutdown(ex))
                {
                }
            }
        }
    }

    private sealed class TileRefreshOutcome
    {
        internal int StatusCode;
        internal string? ReasonPhrase;
        internal byte[]? Bytes;
        internal string? DetectedType;
    }

    private async Task<TileRefreshOutcome?> FetchRefreshedTileAsync(
        Uri uri,
        string? userAgent,
        string? referer,
        TileCacheOptions options,
        string key,
        System.Threading.CancellationToken cancel)
    {
        if (uri.IsLoopback
            || (System.Net.IPAddress.TryParse(uri.DnsSafeHost, out var hostIp) && AttachmentExport.IsBlocked(hostIp))
            || !await AttachmentExport.ValidatePublicHostCachedAsync(uri.DnsSafeHost, cancel).ConfigureAwait(false))
        {
            return null;
        }
        using var request = new HttpRequestMessage(HttpMethod.Get, uri);
        if (!string.IsNullOrEmpty(userAgent))
            request.Headers.TryAddWithoutValidation("User-Agent", userAgent);
        if (!string.IsNullOrEmpty(referer))
            request.Headers.TryAddWithoutValidation("Referer", referer);

        using var response = await TileCache.RefreshHttpClient.SendAsync(
            request, HttpCompletionOption.ResponseHeadersRead, cancel).ConfigureAwait(false);
        if (_disposed) return null;

        if (response.StatusCode == HttpStatusCode.OK)
        {
            using var bodyCts = System.Threading.CancellationTokenSource.CreateLinkedTokenSource(cancel);
            bodyCts.CancelAfter(TimeSpan.FromSeconds(15));
            using var bodyAbort = bodyCts.Token.Register(() =>
            {
                try { response.Dispose(); } catch { }
            });
            using var stream = await response.Content.ReadAsStreamAsync().ConfigureAwait(false);
            var bytes = await ReadBoundedBytesAsync(stream, TileCache.MaxTileBytes, bodyCts.Token).ConfigureAwait(false);
            if (_disposed) return null;
            var headerContentType = response.Content.Headers.ContentType?.MediaType;
            if (bytes != null && TileCache.TryDetectImageContentType(
                bytes, headerContentType, out _, out var detectedType))
            {
                _ = Task.Run(() => TileCache.Shared.Store(
                    key, bytes, detectedType, options, DateTime.UtcNow));
                return new TileRefreshOutcome
                {
                    StatusCode = 200,
                    ReasonPhrase = "OK",
                    Bytes = bytes,
                    DetectedType = detectedType,
                };
            }
            return null;
        }
        if (IsTiandituTileUri(uri.AbsoluteUri)
            && (response.StatusCode == HttpStatusCode.Unauthorized
                || response.StatusCode == HttpStatusCode.Forbidden))
        {
            return new TileRefreshOutcome
            {
                StatusCode = (int)response.StatusCode,
                ReasonPhrase = response.ReasonPhrase ?? "Forbidden",
            };
        }
        return null;
    }

    private async Task RefreshExpiredTileAsync(
        CoreWebView2 core,
        CoreWebView2WebResourceRequestedEventArgs args,
        CoreWebView2Deferral deferral,
        Uri uri,
        string key,
        TileCacheEntry stale,
        TileCacheOptions options)
    {
        var responseSet = false;
        try
        {
            // Read STA COM request headers BEFORE awaiting any off-thread work.
            string? userAgent = null;
            string? referer = null;
            try
            {
                foreach (var header in args.Request.Headers)
                {
                    if (string.Equals(header.Key, "User-Agent", StringComparison.OrdinalIgnoreCase))
                        userAgent = header.Value;
                    else if (string.Equals(header.Key, "Referer", StringComparison.OrdinalIgnoreCase))
                        referer = header.Value;
                }
            }
            catch (Exception ex) when (IsViewerShutdown(ex))
            {
                return;
            }

            // Offload DNS + HTTP fetch cleanly; resume on the UI/STA context before touching WebView2 COM objects.
            var outcome = await FetchRefreshedTileAsync(uri, userAgent, referer, options, key, _lifecycle.Token);
            if (_disposed || outcome == null) return;

            if (outcome.StatusCode == 200 && outcome.Bytes != null && !string.IsNullOrEmpty(outcome.DetectedType))
            {
                args.Response = core.Environment.CreateWebResourceResponse(
                    new MemoryStream(outcome.Bytes, writable: false),
                    200,
                    "OK",
                    $"Content-Type: {outcome.DetectedType}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nX-TrailViewer-Cache: refreshed");
                responseSet = true;
                return;
            }
            if (outcome.StatusCode == 401 || outcome.StatusCode == 403)
            {
                _ = PostTiandituResponseAsync(core, outcome.StatusCode);
                args.Response = core.Environment.CreateWebResourceResponse(
                    Stream.Null,
                    outcome.StatusCode,
                    outcome.ReasonPhrase ?? "Forbidden",
                    "Cache-Control: no-store\r\nX-TrailViewer-Cache: error");
                responseSet = true;
                return;
            }
        }
        catch (OperationCanceledException) when (_disposed)
        {
            return;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or IOException || IsViewerShutdown(ex))
        {
            // Fall back to the stale cached tile when refreshing fails or times out.
        }
        finally
        {
            if (!_disposed && !responseSet)
            {
                try
                {
                    args.Response = CreateCachedTileResponse(core.Environment, stale, "stale");
                }
                catch (Exception ex) when (IsViewerShutdown(ex))
                {
                    // Preview already closed while refresh was finishing.
                }
            }
            try
            {
                deferral.Complete();
            }
            catch (Exception ex) when (IsViewerShutdown(ex))
            {
                // Preview already closed.
            }
        }
    }

    private static CoreWebView2WebResourceResponse CreateCachedTileResponse(
        CoreWebView2Environment environment, TileCacheEntry entry, string cacheHeader) =>
        environment.CreateWebResourceResponse(
            new MemoryStream(entry.Data, writable: false),
            200,
            "OK",
            $"Content-Type: {entry.ContentType}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nX-TrailViewer-Cache: {cacheHeader}");

    /// <summary>
    /// Image loads do not expose an HTTP status to the page. Observe Tianditu responses out of band so only an
    /// explicit authentication failure can invalidate the in-page key; transient failures remain retryable.
    /// Also persists newly fetched valid map tiles into the host disk cache.
    /// </summary>
    private void OnWebResourceResponseReceived(
        object? sender, CoreWebView2WebResourceResponseReceivedEventArgs args)
    {
        ObserveTiandituResponse(args);

        var options = _tileCacheOptions;
        if (!options.Enabled || _disposed) return;
        if ((int)args.Response.StatusCode != 200) return;

        try
        {
            if (args.Response.Headers.Contains("X-TrailViewer-Cache")) return;
        }
        catch (Exception ex) when (IsViewerShutdown(ex))
        {
            return;
        }

        if (!Uri.TryCreate(args.Request.Uri, UriKind.Absolute, out var uri)) return;
        if (!TileCache.TryBuildKey(uri, _customHostMatchers, out var key)) return;

        string? contentType = null;
        try
        {
            if (args.Response.Headers.Contains("Content-Type"))
                contentType = args.Response.Headers.GetHeader("Content-Type");
        }
        catch (Exception ex) when (IsViewerShutdown(ex))
        {
            return;
        }

        if (!string.IsNullOrEmpty(contentType))
        {
            var trimmed = contentType!.TrimStart();
            if (trimmed.StartsWith("text/", StringComparison.OrdinalIgnoreCase)
                || trimmed.StartsWith("application/json", StringComparison.OrdinalIgnoreCase)
                || trimmed.StartsWith("application/xml", StringComparison.OrdinalIgnoreCase)
                || trimmed.StartsWith("application/javascript", StringComparison.OrdinalIgnoreCase))
                return;
        }

        _ = CacheResponseBodyAsync(args.Response, key, contentType, options);
    }

    private static readonly System.Threading.SemaphoreSlim TileCacheBufferGate = new(6, 6);
    private const int MaxPendingTileCacheWrites = 64;
    private static int _pendingTileCacheWrites;

    private async Task CacheResponseBodyAsync(
        CoreWebView2WebResourceResponseView response,
        string key,
        string? contentType,
        TileCacheOptions options)
    {
        if (System.Threading.Interlocked.Increment(ref _pendingTileCacheWrites) > MaxPendingTileCacheWrites)
        {
            System.Threading.Interlocked.Decrement(ref _pendingTileCacheWrites);
            return;
        }
        var entered = false;
        try
        {
            await TileCacheBufferGate.WaitAsync(_lifecycle.Token);
            entered = true;
            if (_disposed) return;
            byte[]? bytes;
            using (var stream = await response.GetContentAsync())
            {
                if (stream == null || _disposed) return;
                // Read the WebView2 COM stream asynchronously on the UI/STA thread before offloading disk I/O.
                bytes = await ReadBoundedBytesAsync(stream, TileCache.MaxTileBytes, _lifecycle.Token);
            }
            if (bytes == null || _disposed) return;
            await Task.Run(() =>
            {
                if (_disposed) return;
                TileCache.Shared.Store(key, bytes, contentType, options, DateTime.UtcNow);
            }).ConfigureAwait(false);
        }
        catch (Exception ex) when (IsViewerShutdown(ex) || ex is IOException or ArgumentException or OperationCanceledException)
        {
            // Cache misses or shutdown races never fail tile rendering.
        }
        finally
        {
            if (entered)
                TileCacheBufferGate.Release();
            System.Threading.Interlocked.Decrement(ref _pendingTileCacheWrites);
        }
    }

    private static async Task<byte[]?> ReadBoundedBytesAsync(
        Stream stream, int maxBytes, System.Threading.CancellationToken cancel)
    {
        var initialCapacity = 32 * 1024;
        try
        {
            if (stream.CanSeek && stream.Length > 0 && stream.Length <= maxBytes)
                initialCapacity = (int)stream.Length;
        }
        catch
        {
            // Some COM streams do not support Length even when CanSeek reports true.
        }
        using var buffer = new MemoryStream(initialCapacity);
        var chunk = new byte[16 * 1024];
        var total = 0;
        int read;
        while ((read = await stream.ReadAsync(chunk, 0, chunk.Length, cancel)) > 0)
        {
            total += read;
            if (total > maxBytes)
                return null;
            buffer.Write(chunk, 0, read);
        }
        return total > 0 ? buffer.ToArray() : null;
    }

    private void ObserveTiandituResponse(CoreWebView2WebResourceResponseReceivedEventArgs args)
    {
        if (!IsTiandituTileUri(args.Request.Uri)) return;
        var status = (int)args.Response.StatusCode;
        if (status < 400) return;
        var core = _webView?.CoreWebView2;
        if (core != null) _ = PostTiandituResponseAsync(core, status);
    }

    internal static bool IsTiandituTileUri(string value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri)
        && uri.Scheme == Uri.UriSchemeHttps
        && (uri.Host.Equals("tianditu.gov.cn", StringComparison.OrdinalIgnoreCase)
            || uri.Host.EndsWith(".tianditu.gov.cn", StringComparison.OrdinalIgnoreCase));

    private async System.Threading.Tasks.Task PostTiandituResponseAsync(CoreWebView2 core, int status)
    {
        try
        {
            await Dispatcher.InvokeAsync(() =>
                core.PostWebMessageAsString($"tianditu-response\t{status}"));
        }
        catch (Exception ex) when (IsViewerShutdown(ex))
        {
            // The preview closed while the response was in flight.
        }
    }

    private void ConfigureTiandituKey(bool english)
    {
        _ = Dispatcher.BeginInvoke(new Action(() =>
        {
            if (_disposed) return;
            bool saved;
            using (BeginModalTextInput())
            {
                saved = TiandituKeyDialog.Show(Window.GetWindow(this), english);
            }
            if (saved)
                NotifyTiandituKeyState();
        }));
    }

    private void RemoveTiandituKey(bool english)
    {
        _ = Dispatcher.BeginInvoke(new Action(() =>
        {
            if (_disposed) return;
            bool removed;
            using (BeginModalTextInput())
            {
                removed = TiandituKeyDialog.Remove(Window.GetWindow(this), english);
            }
            if (removed)
                NotifyTiandituKeyState();
        }));
    }

    private void NotifyTiandituKeyState()
    {
        var key = TiandituKeyStore.Load() ?? string.Empty;
        ViewerBridge.PostMessage(_webView?.CoreWebView2, ViewerMessages.SetTiandituKey(key));
    }
}
