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
    private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!Uri.TryCreate(e.Source, UriKind.Absolute, out var origin)
            || !string.Equals(origin.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)
            || origin.Host != AppHost)
            return;

        string message;
        try
        {
            message = e.TryGetWebMessageAsString();
        }
        catch (ArgumentException)
        {
            return;
        }

        Trace("message from viewer: " + Summarise(message));
        _messageRouter.Route(message);
    }

    private async System.Threading.Tasks.Task CopyToClipboardAsync(string body)
    {
        var split = body.IndexOf('\t');
        var id = split > 0 ? body.Substring(0, split) : "";
        if (split <= 0 || id.Length > 80)
            return;

        string text;
        try
        {
            text = Uri.UnescapeDataString(body.Substring(split + 1));
        }
        catch (UriFormatException)
        {
            SendClipboardResult(id, false, "clipboard text was invalid");
            return;
        }
        if (text.Length > 32000)
        {
            SendClipboardResult(id, false, "clipboard text is too large");
            return;
        }

        try
        {
            await SetClipboardTextAsync(text);
            SendClipboardResult(id, true, "");
        }
        catch (Exception ex) when (ex is InvalidOperationException or ExternalException)
        {
            SendClipboardResult(id, false, ex.Message);
        }
    }

    internal static async System.Threading.Tasks.Task SetClipboardTextAsync(
        string text, Action<string>? writer = null, int attempts = 20, int delayMilliseconds = 50)
    {
        writer = writer ?? Clipboard.SetText;
        attempts = Math.Max(1, attempts);
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                writer(text);
                return;
            }
            catch (ExternalException) when (attempt + 1 < attempts)
            {
                // Another process can briefly own the Windows clipboard (CLIPBRD_E_CANT_OPEN).
                await System.Threading.Tasks.Task.Delay(delayMilliseconds);
            }
        }
    }

    private void SendClipboardResult(string id, bool ok, string detail)
    {
        _ = PostToViewerMessageAsync(ViewerMessages.ClipboardResult(id, ok, detail));
    }

    private void BeginAttachment(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        try
        {
            attachments.BeginUpload(body);
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException)
        {
            SendAttachmentFailure(attachments.CurrentBatch, attachments.CurrentIndex, ex.Message);
        }
    }

    private void AppendAttachment(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        try
        {
            attachments.AppendUpload(body);
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException or IOException)
        {
            SendAttachmentFailure(attachments.CurrentBatch, attachments.CurrentIndex, ex.Message);
        }
    }

    private async System.Threading.Tasks.Task CopyLocalAttachmentAsync(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        AttachmentResult result;
        try
        {
            result = await attachments.CopyLocalAsync(body);
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            return;
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException)
        {
            var parts = body.Split(new[] { '\t' }, 3);
            var index = parts.Length > 1 && int.TryParse(parts[1], out var parsed) ? parsed : -1;
            SendAttachmentFailure(parts.Length > 0 ? parts[0] : "", index, ex.Message);
            return;
        }
        _ = SendAttachmentResultAsync(result);
    }

    private async System.Threading.Tasks.Task ResumeAttachmentsAsync(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        try
        {
            var result = await attachments.ResumeAsync(body);
            _ = PostToViewerMessageAsync(ViewerMessages.AttachmentResume(result));
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            return;
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException)
        {
            var batch = body.Split('\t')[0];
            _ = PostToViewerMessageAsync(ViewerMessages.AttachmentResumeFailure(batch));
            Trace("attachment resume failed: " + ex.Message);
        }
    }

    private async System.Threading.Tasks.Task FinishAttachmentAsync(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        var batch = attachments.CurrentBatch;
        var index = attachments.CurrentIndex;
        var parts = body.Split(new[] { '\t' }, 4);
        if (parts.Length >= 2 && !string.IsNullOrEmpty(parts[0]) && int.TryParse(parts[1], out var parsedIndex))
        {
            batch = parts[0];
            index = parsedIndex;
        }
        AttachmentResult result;
        try
        {
            result = await attachments.CompleteUploadAsync(body);
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            return;
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException or IOException
            or UnauthorizedAccessException or NotSupportedException)
        {
            SendAttachmentFailure(batch, index, ex.Message);
            return;
        }
        _ = SendAttachmentResultAsync(result);
    }

    private async System.Threading.Tasks.Task DownloadAttachmentAsync(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        AttachmentResult result;
        try
        {
            result = await attachments.DownloadAsync(body);
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException or UriFormatException)
        {
            var parts = body.Split(new[] { '\t' }, 3);
            var index = parts.Length > 1 && int.TryParse(parts[1], out var parsed) ? parsed : -1;
            SendAttachmentFailure(parts.Length > 0 ? parts[0] : "", index, ex.Message);
            return;
        }
        await SendAttachmentResultAsync(result);
    }

    private void SendAttachmentFailure(string batch, int index, string detail)
    {
        _ = SendAttachmentResultAsync(new AttachmentResult(batch, index, false, "", detail));
    }

    private async System.Threading.Tasks.Task SendAttachmentResultAsync(AttachmentResult result)
    {
        await PostToViewerMessageAsync(ViewerMessages.AttachmentResult(result)).ConfigureAwait(false);
    }

    private static bool IsEnglishMessage(string message) =>
        message.EndsWith("\ten", StringComparison.Ordinal);

    private void SaveViewerSettings(string query)
    {
        var previous = _tileCacheOptions;
        ViewerPreferences.SaveFromQuery(query);
        var nextHostTheme = ViewerPreferences.ResolveHostTheme();
        if (nextHostTheme != _hostTheme)
        {
            _hostTheme = nextHostTheme;
            if (!_disposed)
            {
                _ = Dispatcher.BeginInvoke(new Action(() =>
                {
                    if (!_disposed)
                    {
                        var isLight = nextHostTheme == QuickLook.Common.Plugin.Themes.Light;
                        Background = isLight
                            ? new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(238, 242, 246))
                            : new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(24, 24, 24));
                        if (_webView != null)
                        {
                            _webView.DefaultBackgroundColor = isLight
                                ? System.Drawing.Color.FromArgb(255, 238, 242, 246)
                                : System.Drawing.Color.FromArgb(255, 24, 24, 24);
                        }
                        HostThemeChanged?.Invoke(nextHostTheme);
                    }
                }));
            }
        }
        var updated = ViewerPreferences.ReadTileCacheOptions();
        _tileCacheOptions = updated;
        var limitTightened = updated.MaxMegabytes > 0
            && (previous.MaxMegabytes <= 0 || updated.MaxMegabytes < previous.MaxMegabytes);
        var ageTightened = updated.MaxAgeDays > 0
            && (previous.MaxAgeDays <= 0 || updated.MaxAgeDays < previous.MaxAgeDays);
        if (updated.Enabled && (limitTightened || ageTightened))
        {
            TileCache.Shared.SchedulePrune(
                updated,
                removeExpired: TileCache.IsNetworkAvailable(),
                stats =>
                {
                    if (!_disposed)
                        _ = PostToViewerMessageAsync(ViewerMessages.TileCacheStats(stats.TotalBytes, stats.TileCount));
                });
        }
    }

    private void SaveCustomSources(string json)
    {
        _ = CustomSourceStore.SaveJson(json);
        var matchers = TileCache.BuildCustomHostMatchers(CustomSourceStore.LoadJson());
        _customHostMatchers = matchers;
        var core = _webView?.CoreWebView2;
        if (core != null && !_disposed)
            RegisterTileCacheFilters(core, matchers);
    }

    private long _recapPeakSaveSeq;
    private readonly object _recapPeakSaveGate = new();

    private void SaveRecapPeaks(string json)
    {
        var seq = System.Threading.Interlocked.Increment(ref _recapPeakSaveSeq);
        _ = Task.Run(() =>
        {
            lock (_recapPeakSaveGate)
            {
                if (System.Threading.Volatile.Read(ref _recapPeakSaveSeq) != seq)
                    return;
                RecapPeakStore.SaveJson(json);
            }
        });
    }

    private void LoadRecapPeaks()
    {
        _ = Task.Run(() =>
        {
            try
            {
                if (_disposed) return;
                var json = RecapPeakStore.LoadJson() ?? "{}";
                if (_disposed) return;
                _ = PostToViewerMessageAsync(ViewerMessages.RecapPeaksData(json));
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException
                or ObjectDisposedException or InvalidOperationException)
            {
                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.RecapPeaksData("{}"));
            }
        });
    }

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
            if (uri.IsLoopback
                || (System.Net.IPAddress.TryParse(uri.DnsSafeHost, out var hostIp) && AttachmentExport.IsBlocked(hostIp))
                || !await AttachmentExport.ValidatePublicHostAsync(uri.DnsSafeHost, _lifecycle.Token).ConfigureAwait(false))
            {
                return;
            }
            using var request = new HttpRequestMessage(HttpMethod.Get, uri);
            try
            {
                foreach (var header in args.Request.Headers)
                {
                    if (string.Equals(header.Key, "User-Agent", StringComparison.OrdinalIgnoreCase)
                        || string.Equals(header.Key, "Referer", StringComparison.OrdinalIgnoreCase))
                    {
                        request.Headers.TryAddWithoutValidation(header.Key, header.Value);
                    }
                }
            }
            catch (Exception ex) when (IsViewerShutdown(ex))
            {
                return;
            }

            using var response = await TileCache.RefreshHttpClient.SendAsync(
                request, HttpCompletionOption.ResponseHeadersRead, _lifecycle.Token);
            if (_disposed) return;

            if (response.StatusCode == HttpStatusCode.OK)
            {
                using var bodyCts = System.Threading.CancellationTokenSource.CreateLinkedTokenSource(_lifecycle.Token);
                bodyCts.CancelAfter(TimeSpan.FromSeconds(15));
                using var bodyAbort = bodyCts.Token.Register(() =>
                {
                    try { response.Dispose(); } catch { }
                });
                using var stream = await response.Content.ReadAsStreamAsync();
                var bytes = await ReadBoundedBytesAsync(stream, TileCache.MaxTileBytes, bodyCts.Token);
                if (_disposed) return;
                var headerContentType = response.Content.Headers.ContentType?.MediaType;
                if (bytes != null && TileCache.TryDetectImageContentType(
                    bytes, headerContentType, out _, out var detectedType))
                {
                    _ = Task.Run(() => TileCache.Shared.Store(
                        key, bytes, detectedType, options, DateTime.UtcNow));
                    if (!_disposed)
                    {
                        args.Response = core.Environment.CreateWebResourceResponse(
                            new MemoryStream(bytes, writable: false),
                            200,
                            "OK",
                            $"Content-Type: {detectedType}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nX-TrailViewer-Cache: refreshed");
                        responseSet = true;
                    }
                    return;
                }
            }
            else if (IsTiandituTileUri(uri.AbsoluteUri)
                && (response.StatusCode == HttpStatusCode.Unauthorized
                    || response.StatusCode == HttpStatusCode.Forbidden))
            {
                _ = PostTiandituResponseAsync(core, (int)response.StatusCode);
                if (!_disposed)
                {
                    args.Response = core.Environment.CreateWebResourceResponse(
                        Stream.Null,
                        (int)response.StatusCode,
                        response.ReasonPhrase ?? "Forbidden",
                        "Cache-Control: no-store\r\nX-TrailViewer-Cache: error");
                    responseSet = true;
                }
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

    private async Task CacheResponseBodyAsync(
        CoreWebView2WebResourceResponseView response,
        string key,
        string? contentType,
        TileCacheOptions options)
    {
        var entered = false;
        try
        {
            if (!await TileCacheBufferGate.WaitAsync(0, _lifecycle.Token))
                return;
            entered = true;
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

    /// <summary>The trace is read by a person watching the harness: a chunk of base64 is not worth a line.</summary>
    private static string Summarise(string message) =>
        message.StartsWith("exportchunk\t", StringComparison.Ordinal)
            ? "exportchunk ..."
            : message.StartsWith("trackchunk\t", StringComparison.Ordinal)
                ? "trackchunk ..."
            : message.StartsWith("attachmentchunk\t", StringComparison.Ordinal)
                ? "attachmentchunk ..."
            : message.StartsWith("clipboard\t", StringComparison.Ordinal)
                ? "clipboard ..."
            : message.StartsWith("custom-sources\t", StringComparison.Ordinal)
                ? "custom-sources ..."
            : message.StartsWith("probe-node\t", StringComparison.Ordinal)
                ? "probe-node ..."
            : message.StartsWith("track-import-", StringComparison.Ordinal)
                ? "track-import ..."
            : message.StartsWith("rename-tracks\t", StringComparison.Ordinal)
                ? "rename-tracks ..."
            : message.StartsWith("recap-peaks\t", StringComparison.Ordinal)
                ? "recap-peaks ..."
            : message.StartsWith("settings\t", StringComparison.Ordinal)
                ? "settings ..."
                : message;

    // The overlay arrives as base64 in pieces, because a large PNG is close to the size where one
    // postMessage starts to be unreliable. The id, sequence and count make a lost or duplicated piece visible
    // instead of publishing a plausible-looking but corrupt PNG.
    private void BeginExport(string body)
    {
        try
        {
            _overlay.Begin(body);
        }
        catch (InvalidDataException ex)
        {
            FailExport(ex.Message);
        }
    }

    private void AppendExport(string body)
    {
        try
        {
            _overlay.Append(body);
        }
        catch (Exception ex) when (ex is FormatException or InvalidDataException or IOException)
        {
            FailExport(ex.Message);
        }
    }

    /// <summary>Copies a completed transparent PNG overlay onto the Windows clipboard (preserving alpha via the PNG format).</summary>
    private async System.Threading.Tasks.Task FinishExportClipboardAsync(string body)
    {
        var tab = body.IndexOf('\t');
        var id = tab >= 0 ? body.Substring(0, tab) : body;
        var ok = false;
        try
        {
            OverlayTransferResult? picture;
            try
            {
                picture = _overlay.Complete(body);
            }
            catch (InvalidDataException ex)
            {
                Trace($"clipboard overlay failed: {ex.Message}");
                return;
            }
            if (picture == null)
                return;

            using (picture)
            {
                var pngBytes = picture.Picture.ToArray();
                if (pngBytes.Length == 0)
                    return;

                try
                {
                    await SetClipboardPngAsync(pngBytes);
                    ok = true;
                }
                catch (Exception ex) when (ex is InvalidOperationException or ExternalException or NotSupportedException or FormatException)
                {
                    Trace($"clipboard overlay write failed: {ex.Message}");
                }
            }
        }
        finally
        {
            if (!_disposed && !string.IsNullOrEmpty(id))
                _ = PostToViewerMessageAsync(ViewerMessages.OverlayClipboardResult(id, ok));
        }
    }

    private static async System.Threading.Tasks.Task SetClipboardPngAsync(
        byte[] pngBytes, int attempts = 20, int delayMilliseconds = 50)
    {
        attempts = Math.Max(1, attempts);
        var bitmap = new System.Windows.Media.Imaging.BitmapImage();
        using (var bmpStream = new MemoryStream(pngBytes, writable: false))
        {
            bitmap.BeginInit();
            bitmap.CacheOption = System.Windows.Media.Imaging.BitmapCacheOption.OnLoad;
            bitmap.StreamSource = bmpStream;
            bitmap.EndInit();
            bitmap.Freeze();
        }
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                using var pngStream = new MemoryStream(pngBytes, writable: false);
                var data = new DataObject();
                data.SetData("PNG", pngStream, false);
                data.SetImage(bitmap);
                Clipboard.SetDataObject(data, true);
                return;
            }
            catch (ExternalException) when (attempt + 1 < attempts)
            {
                await System.Threading.Tasks.Task.Delay(delayMilliseconds);
            }
        }
    }

    /// <summary>Writes the picture beside the track, or into the plugin's own folder when that one is read-only.</summary>
    private async System.Threading.Tasks.Task FinishExportAsync(string body)
    {
        OverlayTransferResult? picture;
        try
        {
            picture = _overlay.Complete(body);
        }
        catch (InvalidDataException ex)
        {
            FailExport(ex.Message);
            return;
        }
        if (picture == null)
            return;

        string target;
        try
        {
            target = OverlayTarget(_sourcePath ?? string.Empty, picture.Name);
            await System.Threading.Tasks.Task.Run(
                () => AtomicFile.Write(target, picture.Picture), _lifecycle.Token);
        }
        catch (OperationCanceledException) when (_disposed)
        {
            return;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException)
        {
            // A network share, a locked folder, a read-only stick: the picture is kept rather than dropped.
            try
            {
                var fallback = Path.Combine(SettingHelper.LocalDataPath, "exports");
                Directory.CreateDirectory(fallback);
                target = Path.Combine(fallback, picture.Name);
                await System.Threading.Tasks.Task.Run(
                    () => AtomicFile.Write(target, picture.Picture), _lifecycle.Token);
            }
            catch (OperationCanceledException) when (_disposed)
            {
                return;
            }
            catch (Exception inner)
            {
                Trace($"export failed: {ex.Message} / {inner.Message}");
                _ = PostToViewerMessageAsync(ViewerMessages.OverlayFailed(inner.Message));
                return;
            }
        }
        finally
        {
            picture.Dispose();
        }

        Trace($"exported overlay to {target}");
        _ = PostToViewerMessageAsync(ViewerMessages.OverlayExported(target));
    }

    private void FailExport(string detail)
    {
        _overlay.Reset();
        Trace("export failed: " + detail);
        _ = PostToViewerMessageAsync(ViewerMessages.OverlayFailed(detail));
    }

    private void BeginTrackSave(string body)
    {
        try
        {
            _trackSave.Begin(body);
        }
        catch (InvalidDataException ex)
        {
            var tab = body.IndexOf('\t');
            var id = !string.IsNullOrEmpty(_trackSave.CurrentId)
                ? _trackSave.CurrentId
                : (tab > 0 ? body.Substring(0, tab) : string.Empty);
            _trackSave.Reset();
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(id, 1, "", ex.Message));
        }
    }

    private void AppendTrackSave(string body)
    {
        try
        {
            _trackSave.Append(body);
        }
        catch (Exception ex) when (ex is FormatException or InvalidDataException or IOException)
        {
            var id = _trackSave.CurrentId;
            _trackSave.Reset();
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(id, 1, "", ex.Message));
        }
    }

    private async System.Threading.Tasks.Task FinishTrackSaveAsync(string id)
    {
        TrackSavePayload? payload;
        try
        {
            payload = _trackSave.Complete(id);
        }
        catch (InvalidDataException ex)
        {
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(id, 1, "", ex.Message));
            return;
        }
        if (payload == null)
            return;

        // Yield off CoreWebView2.WebMessageReceived before pumping a modal SaveFileDialog.
        await System.Windows.Threading.Dispatcher.Yield(System.Windows.Threading.DispatcherPriority.Normal);
        if (_disposed)
            return;

        string? targetPath = null;
        var createBackup = false;
        var format = payload.Format;
        var sourceExt = !string.IsNullOrEmpty(_sourcePath) ? Path.GetExtension(_sourcePath) : string.Empty;
        var expectedExt = TrackSaveService.GetDefaultExtension(format);
        var isSameOverwritableFormat = TrackSaveService.IsOverwritableFormat(format)
            && !string.IsNullOrEmpty(_sourcePath)
            && string.Equals(sourceExt, expectedExt, StringComparison.OrdinalIgnoreCase);
        if (payload.Overwrite && isSameOverwritableFormat)
        {
            ClearApprovedSave();
            targetPath = _sourcePath;
            createBackup = true;
        }
        else if (!string.IsNullOrWhiteSpace(_approvedSavePath)
            && DateTime.UtcNow <= _approvedSaveExpiresUtc
            && string.Equals(_approvedSaveFormat, format, StringComparison.OrdinalIgnoreCase))
        {
            targetPath = _approvedSavePath;
            ClearApprovedSave();
            if (!isSameOverwritableFormat && !string.IsNullOrEmpty(_sourcePath)
                && string.Equals(targetPath, _sourcePath, StringComparison.OrdinalIgnoreCase))
            {
                _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(
                    payload.Id, 1, "", "Cannot overwrite the original file with a different format."));
                return;
            }
            createBackup = isSameOverwritableFormat && string.Equals(targetPath, _sourcePath, StringComparison.OrdinalIgnoreCase);
        }
        else
        {
            ClearApprovedSave();
            var initialDir = !string.IsNullOrEmpty(_sourcePath)
                ? (Path.GetDirectoryName(_sourcePath) ?? Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments))
                : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            var owner = Window.GetWindow(this);
            var english = !ViewerPreferences.IsChinese();
            TrackPickerDialog.SavePickResult? picked;
            using (BeginModalTextInput())
            {
                picked = TrackPickerDialog.ShowSave(
                    owner,
                    initialDir,
                    payload.FileName,
                    format,
                    english,
                    SetModalTextComposing);
            }
            if (picked == null || string.IsNullOrWhiteSpace(picked.Path))
            {
                _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(payload.Id, 2, "", "cancelled"));
                return;
            }
            if (!string.Equals(picked.Format, format, StringComparison.OrdinalIgnoreCase))
            {
                _approvedSavePath = picked.Path;
                _approvedSaveFormat = picked.Format;
                _approvedSaveExpiresUtc = DateTime.UtcNow.AddSeconds(10);
                _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(payload.Id, 3, picked.Path, picked.Format));
                return;
            }
            targetPath = picked.Path;
            if (!isSameOverwritableFormat && !string.IsNullOrEmpty(_sourcePath)
                && string.Equals(targetPath, _sourcePath, StringComparison.OrdinalIgnoreCase))
            {
                _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(
                    payload.Id, 1, "", "Cannot overwrite the original file with a different format."));
                return;
            }
            createBackup = isSameOverwritableFormat && string.Equals(targetPath, _sourcePath, StringComparison.OrdinalIgnoreCase);
        }

        try
        {
            var resolvedPath = targetPath!;
            var docDir = !string.IsNullOrEmpty(_path) ? Path.GetDirectoryName(_path) : null;
            var fileRoot = _fileRoot;
            if (string.Equals(format, "kmz", StringComparison.OrdinalIgnoreCase))
            {
                await System.Threading.Tasks.Task.Run(
                    () => KmzArchive.WriteKmzToFileAsync(
                        resolvedPath,
                        createBackup,
                        payload.Bytes,
                        docDir,
                        fileRoot,
                        payload.PackRemoteImages,
                        onProgress: (completed, total, failed) =>
                        {
                            if (!_disposed)
                            {
                                _ = PostToViewerMessageAsync(
                                    ViewerMessages.TrackSaveProgress(payload.Id, completed, total, failed));
                            }
                        },
                        cancel: _lifecycle.Token),
                    _lifecycle.Token);
            }
            else
            {
                await System.Threading.Tasks.Task.Run(
                    () => TrackSaveService.WriteWithBackup(resolvedPath, payload.Bytes, createBackup),
                    System.Threading.CancellationToken.None);
            }
            var didOverwrite = isSameOverwritableFormat && (payload.Overwrite || createBackup);
            var savedSameAsSource = !string.IsNullOrEmpty(_sourcePath)
                && string.Equals(resolvedPath, _sourcePath, StringComparison.OrdinalIgnoreCase);
            if (didOverwrite || savedSameAsSource)
            {
                SetEditorDirty(false);
            }
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(
                payload.Id, 0, resolvedPath, didOverwrite ? "overwrote" : ""));
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException or InvalidDataException)
        {
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(payload.Id, 1, "", ex.Message));
        }
    }

    private const long MaxImportTrackBytes = MaxInputBytes;

    private async Task ListSiblingTracksAsync(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Length > 80)
            return;

        var sourcePath = _sourcePath;
        var json = await Task.Run(() =>
        {
            if (string.IsNullOrEmpty(sourcePath))
                return "[]";
            var folder = Path.GetDirectoryName(sourcePath);
            if (string.IsNullOrEmpty(folder) || !Directory.Exists(folder))
                return "[]";

            var items = new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string, object>>();
            try
            {
                var currentFull = Path.GetFullPath(sourcePath);
                foreach (var file in Directory.EnumerateFiles(folder))
                {
                    var ext = Path.GetExtension(file);
                    if (!string.Equals(ext, ".gpx", StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(ext, ".kml", StringComparison.OrdinalIgnoreCase))
                        continue;
                    if (string.Equals(Path.GetFullPath(file), currentFull, StringComparison.OrdinalIgnoreCase))
                        continue;
                    try
                    {
                        var info = new FileInfo(file);
                        if (!info.Exists || (info.Attributes & FileAttributes.Hidden) != 0)
                            continue;
                        if (info.Length <= 0 || info.Length > MaxImportTrackBytes)
                            continue;
                        items.Add(new System.Collections.Generic.Dictionary<string, object>
                        {
                            ["name"] = info.Name,
                            ["size"] = info.Length,
                        });
                    }
                    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                    {
                        // Skip unreadable entries.
                    }
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                return "[]";
            }

            items.Sort((a, b) => string.Compare(
                (string)a["name"], (string)b["name"], StringComparison.OrdinalIgnoreCase));
            if (items.Count > 30)
                items.RemoveRange(30, items.Count - 30);

            var serializer = new System.Web.Script.Serialization.JavaScriptSerializer();
            return serializer.Serialize(items);
        }).ConfigureAwait(false);

        if (!_disposed)
            _ = PostToViewerMessageAsync(ViewerMessages.TrackImportList(id, json));
    }

    private static string EscapeJsonString(string value)
    {
        var sb = new System.Text.StringBuilder(value.Length + 8);
        foreach (var ch in value)
        {
            switch (ch)
            {
                case '\\': sb.Append("\\\\"); break;
                case '"': sb.Append("\\\""); break;
                case '\r': sb.Append("\\r"); break;
                case '\n': sb.Append("\\n"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (ch < 0x20) sb.Append("\\u").Append(((int)ch).ToString("x4"));
                    else sb.Append(ch);
                    break;
            }
        }
        return sb.ToString();
    }

    private async Task ImportExternalTrackAsync(string body)
    {
        var parts = body.Split(new[] { '\t' }, 3);
        if (parts.Length < 2)
            return;

        var id = parts[0];
        var mode = parts[1];
        if (string.IsNullOrWhiteSpace(id) || id.Length > 80)
            return;

        var isCompare = string.Equals(mode, "compare", StringComparison.Ordinal);
        var isRecap = string.Equals(mode, "recap", StringComparison.Ordinal);
        if (isCompare || isRecap)
        {
            await System.Windows.Threading.Dispatcher.Yield(System.Windows.Threading.DispatcherPriority.Normal);
            if (_disposed)
                return;

            var initialDir = !string.IsNullOrEmpty(_sourcePath)
                ? Path.GetDirectoryName(_sourcePath)
                : null;
            var owner = Window.GetWindow(this);
            var english = !ViewerPreferences.IsChinese();
            var minRecapNeed = 2;
            if (parts.Length >= 3 && int.TryParse(Uri.UnescapeDataString(parts[2]), out var parsedNeed) && parsedNeed >= 1 && parsedNeed <= 20)
                minRecapNeed = parsedNeed;

            TrackPickerDialog.MultiPickResult pickResult;
            using (BeginModalTextInput())
            {
                var titleOverride = isRecap
                    ? (english
                        ? $"TrailViewer · Select tracks for Annual Recap (at least {minRecapNeed})"
                        : $"选择用于年度回顾的轨迹（至少再选 {minRecapNeed} 条）")
                    : (english
                        ? "TrailViewer · Select reference tracks"
                        : "选择要叠入对比的参考轨迹（可多选）");
                pickResult = TrackPickerDialog.ShowMultipleWithRecap(
                    owner,
                    initialDir,
                    _sourcePath,
                    english,
                    allowAllFormats: true,
                    titleOverride: titleOverride,
                    recapOnly: isRecap,
                    minRecapSelect: minRecapNeed,
                    onTextComposing: SetModalTextComposing);
            }
            var pickedList = pickResult.Paths;
            var shouldOpenRecap = pickResult.OpenRecap;
            if (pickedList.Count == 0)
            {
                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 2, "", "cancelled"));
                return;
            }

            try
            {
                var totalFiles = pickedList.Count;
                for (var fileIndex = 0; fileIndex < totalFiles; fileIndex++)
                {
                    if (_disposed || _lifecycle.IsCancellationRequested)
                        return;

                    var filePath = pickedList[fileIndex];
                    var fileName = Path.GetFileName(filePath);
                    var extItem = Path.GetExtension(filePath);
                    if (!string.Equals(extItem, ".gpx", StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(extItem, ".kml", StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(extItem, ".kmz", StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(extItem, ".fit", StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(extItem, ".tcx", StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(extItem, ".geojson", StringComparison.OrdinalIgnoreCase))
                    {
                        await PostToViewerMessageAsync(ViewerMessages.TrackImportItem(
                            id, fileIndex, totalFiles, 1, fileName, "", "code:unsupported_format"))
                            .ConfigureAwait(false);
                        continue;
                    }

                    var isKmz = string.Equals(extItem, ".kmz", StringComparison.OrdinalIgnoreCase);
                    var maxOuterBytes = isKmz ? MaxKmzInputBytes : MaxInputBytes;
                    string? itemError = null;
                    string? sourceId = null;
                    const int streamRawChunkBytes = 24 * 1024; // divisible by 3 -> 32,768 chars (~65.5 KB UTF-16, below 85 KB LOH)

                    try
                    {
                        var info = new FileInfo(filePath);
                        if (!info.Exists)
                        {
                            itemError = "code:file_not_found";
                        }
                        else if (info.Length > maxOuterBytes)
                        {
                            var limitMb = Math.Max(1L, maxOuterBytes / (1024L * 1024L));
                            itemError = $"code:file_too_large:{limitMb}";
                        }
                        else
                        {
                            if (isKmz)
                            {
                                using var archive = System.IO.Compression.ZipFile.OpenRead(filePath);
                                System.IO.Compression.ZipArchiveEntry? kmlEntry = null;
                                foreach (var entry in archive.Entries)
                                {
                                    if (!entry.FullName.EndsWith(".kml", StringComparison.OrdinalIgnoreCase))
                                        continue;
                                    if (kmlEntry == null)
                                        kmlEntry = entry;
                                    if (string.Equals(entry.Name, "doc.kml", StringComparison.OrdinalIgnoreCase))
                                    {
                                        kmlEntry = entry;
                                        break;
                                    }
                                }
                                if (kmlEntry == null)
                                {
                                    itemError = "code:kmz_no_kml";
                                }
                                else if (kmlEntry.Length > MaxInputBytes)
                                {
                                    var limitMb = Math.Max(1L, MaxInputBytes / (1024L * 1024L));
                                    itemError = $"code:file_too_large:{limitMb}";
                                }
                                else
                                {
                                    sourceId = RegisterLoadedTrackPath(filePath);
                                    using var entryStream = kmlEntry.Open();
                                    await StreamBase64ChunksToViewerAsync(
                                        id, entryStream, kmlEntry.Length, MaxInputBytes, streamRawChunkBytes, _lifecycle.Token)
                                        .ConfigureAwait(false);
                                }
                            }
                            else
                            {
                                sourceId = RegisterLoadedTrackPath(filePath);
                                using var fs = new FileStream(
                                    filePath, FileMode.Open, FileAccess.Read, FileShare.Read, 64 * 1024, useAsync: true);
                                await StreamBase64ChunksToViewerAsync(
                                    id, fs, info.Length, MaxInputBytes, streamRawChunkBytes, _lifecycle.Token)
                                    .ConfigureAwait(false);
                            }
                        }
                    }
                    catch (InvalidDataException ex) when (string.Equals(ex.Message, "track file exceeds size limit", StringComparison.Ordinal))
                    {
                        var limitMb = Math.Max(1L, MaxInputBytes / (1024L * 1024L));
                        itemError = $"code:file_too_large:{limitMb}";
                    }
                    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException or ArgumentException or NotSupportedException)
                    {
                        itemError = ex.Message;
                    }

                    if (_disposed || _lifecycle.IsCancellationRequested)
                        return;

                    if (itemError != null)
                    {
                        await PostToViewerMessageAsync(ViewerMessages.TrackImportItem(
                            id, fileIndex, totalFiles, 1, fileName, "", itemError))
                            .ConfigureAwait(false);
                        continue;
                    }

                    await PostToViewerMessageAsync(ViewerMessages.TrackImportItem(
                        id, fileIndex, totalFiles, 0, fileName, sourceId ?? "", ""))
                        .ConfigureAwait(false);
                }

                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 0, shouldOpenRecap ? "__stream_recap__" : "__stream__", ""));
            }
            catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException or ArgumentException or NotSupportedException)
            {
                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 1, "", ex.Message));
            }
            return;
        }

        string? targetPath = null;
        if (string.Equals(mode, "dialog", StringComparison.Ordinal))
        {
            await System.Windows.Threading.Dispatcher.Yield(System.Windows.Threading.DispatcherPriority.Normal);
            if (_disposed)
                return;

            var initialDir = !string.IsNullOrEmpty(_sourcePath)
                ? Path.GetDirectoryName(_sourcePath)
                : null;
            var owner = Window.GetWindow(this);
            var english = !ViewerPreferences.IsChinese();
            string? picked;
            using (BeginModalTextInput())
            {
                picked = TrackPickerDialog.Show(owner, initialDir, _sourcePath, english, onTextComposing: SetModalTextComposing);
            }
            if (string.IsNullOrWhiteSpace(picked))
            {
                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 2, "", "cancelled"));
                return;
            }
            targetPath = picked;
        }
        else if (string.Equals(mode, "sibling", StringComparison.Ordinal) && parts.Length >= 3)
        {
            string fileName;
            try
            {
                fileName = Uri.UnescapeDataString(parts[2]);
            }
            catch (UriFormatException)
            {
                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 1, "", "invalid file name"));
                return;
            }
            if (string.IsNullOrWhiteSpace(fileName)
                || fileName.IndexOfAny(new[] { '\\', '/', ':' }) >= 0
                || fileName.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0
                || string.IsNullOrEmpty(_sourcePath))
            {
                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 1, "", "invalid file name"));
                return;
            }
            var folder = Path.GetDirectoryName(Path.GetFullPath(_sourcePath));
            if (string.IsNullOrEmpty(folder))
                return;
            string candidate;
            try
            {
                candidate = Path.GetFullPath(Path.Combine(folder, fileName));
            }
            catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
            {
                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 1, "", "invalid file name"));
                return;
            }
            var prefix = folder.EndsWith(Path.DirectorySeparatorChar.ToString(), StringComparison.Ordinal)
                ? folder
                : folder.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                    + Path.DirectorySeparatorChar;
            if (!candidate.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) || !File.Exists(candidate))
            {
                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 1, "", "file not found"));
                return;
            }
            targetPath = candidate;
        }
        else
        {
            return;
        }

        var ext = Path.GetExtension(targetPath);
        var supported = string.Equals(ext, ".gpx", StringComparison.OrdinalIgnoreCase)
            || string.Equals(ext, ".kml", StringComparison.OrdinalIgnoreCase);
        if (!supported)
        {
            if (!_disposed)
                _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 1, "", "unsupported format"));
            return;
        }

        try
        {
            var resolved = targetPath;
            var name = Path.GetFileName(resolved);
            var info = new FileInfo(resolved);
            if (!info.Exists)
                throw new FileNotFoundException("file not found");
            if (info.Length > MaxImportTrackBytes)
                throw new InvalidDataException($"file exceeds {MaxImportTrackBytes / (1024 * 1024)} MB limit");

            // Stream 24 KB binary chunks (divisible by 3 -> 32,768 chars / ~65.5 KB UTF-16, strictly below .NET 85 KB LOH).
            using var fs = new FileStream(
                resolved, FileMode.Open, FileAccess.Read, FileShare.Read, 64 * 1024, useAsync: true);
            await StreamBase64ChunksToViewerAsync(id, fs, info.Length, MaxImportTrackBytes, 24 * 1024, _lifecycle.Token)
                .ConfigureAwait(false);

            if (!_disposed)
                _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 0, name, ""));
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            // Preview closed while reading.
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException or NotSupportedException)
        {
            if (!_disposed)
                _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 1, "", ex.Message));
        }
    }

    private async Task StreamBase64ChunksToViewerAsync(
        string id,
        Stream stream,
        long expectedLength,
        long maxBytes,
        int rawChunkBytes,
        System.Threading.CancellationToken cancel)
    {
        var alignedChunk = Math.Max(3, (rawChunkBytes / 3) * 3);
        var estimatedChunks = expectedLength > 0
            ? (int)Math.Max(1L, (expectedLength + alignedChunk - 1) / alignedChunk)
            : 1;
        var buffer = new byte[alignedChunk];
        long totalRead = 0;
        var chunkIndex = 0;

        while (true)
        {
            cancel.ThrowIfCancellationRequested();
            if (_disposed)
                return;

            var filled = 0;
            while (filled < alignedChunk)
            {
                var n = await stream.ReadAsync(buffer, filled, alignedChunk - filled, cancel).ConfigureAwait(false);
                if (n <= 0)
                    break;
                filled += n;
                totalRead += n;
                if (totalRead > maxBytes)
                    throw new InvalidDataException("track file exceeds size limit");
            }

            if (filled == 0)
            {
                if (chunkIndex == 0)
                {
                    await PostToViewerMessageAsync(ViewerMessages.TrackImportChunk(id, 0, 1, string.Empty))
                        .ConfigureAwait(false);
                }
                break;
            }

            var slice = Convert.ToBase64String(buffer, 0, filled);
            var totalChunks = Math.Max(estimatedChunks, chunkIndex + 1);
            await PostToViewerMessageAsync(ViewerMessages.TrackImportChunk(id, chunkIndex, totalChunks, slice))
                .ConfigureAwait(false);
            chunkIndex++;
            if (filled < alignedChunk)
                break;
        }
    }

    private int _updateDownloading;

    private async Task CheckUpdateAsync(bool force)
    {
        if (_disposed)
            return;
        try
        {
            var info = await UpdateChecker.CheckLatestAsync(force, _lifecycle.Token).ConfigureAwait(false);
            if (!_disposed)
                _ = PostToViewerMessageAsync(ViewerMessages.UpdateStatus(UpdateChecker.SerializeStatus(info)));
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            // Preview closed while checking.
        }
    }

    private async Task DownloadUpdateAsync(string body)
    {
        if (_disposed)
            return;
        if (System.Threading.Interlocked.CompareExchange(ref _updateDownloading, 1, 0) != 0)
            return;

        try
        {
            _ = body;
            var cachedState = UpdateChecker.LoadState();
            var assetUrl = cachedState.AssetUrl ?? string.Empty;
            var assetName = cachedState.AssetName ?? string.Empty;
            var fallbackUrl = cachedState.FallbackAssetUrl ?? string.Empty;
            var expectedSha = cachedState.ExpectedSha256 ?? string.Empty;
            if (string.IsNullOrWhiteSpace(assetUrl)
                || string.IsNullOrWhiteSpace(assetName)
                || !UpdateChecker.IsValidSha256(expectedSha))
            {
                throw new InvalidDataException("no verified update package is available; please check for updates again");
            }
            var downloadedPath = await UpdateChecker.DownloadPackageAsync(
                assetUrl,
                assetName,
                onProgress: (downloaded, total) =>
                {
                    if (!_disposed)
                        _ = PostToViewerMessageAsync(ViewerMessages.UpdateDownloadProgress(downloaded, total));
                },
                cancel: _lifecycle.Token,
                fallbackAssetUrl: fallbackUrl,
                expectedSha256: expectedSha).ConfigureAwait(false);

            if (_disposed)
                return;

            UpdateChecker.LaunchPackageInstaller(downloadedPath);
            _ = PostToViewerMessageAsync(ViewerMessages.UpdateDownloadResult(true, downloadedPath));
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            // Preview closed while downloading.
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or InvalidDataException
            or IOException or UnauthorizedAccessException or UriFormatException or System.ComponentModel.Win32Exception)
        {
            if (!_disposed)
                _ = PostToViewerMessageAsync(ViewerMessages.UpdateDownloadResult(false, ex.Message));
        }
        finally
        {
            System.Threading.Interlocked.Exchange(ref _updateDownloading, 0);
        }
    }

    private void IgnoreUpdateVersion(string rawVersion)
    {
        if (_disposed)
            return;
        string version;
        try
        {
            version = Uri.UnescapeDataString(rawVersion);
        }
        catch (UriFormatException)
        {
            return;
        }
        var info = UpdateChecker.IgnoreVersion(version);
        _ = PostToViewerMessageAsync(ViewerMessages.UpdateStatus(UpdateChecker.SerializeStatus(info)));
    }

    private void OpenUpdateReleaseUrl(string rawUrl)
    {
        if (_disposed)
            return;
        string url;
        try
        {
            url = Uri.UnescapeDataString(rawUrl);
        }
        catch (UriFormatException)
        {
            url = UpdateChecker.ReleasesPageUrl;
        }
        var safeUrl = UpdateChecker.IsAllowedReleasePageUrl(url) ? url : UpdateChecker.ReleasesPageUrl;
        try
        {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
            {
                FileName = safeUrl,
                UseShellExecute = true,
            });
        }
        catch
        {
            // Ignore shell launch failures.
        }
    }

    private string RegisterLoadedTrackPath(string filePath)
    {
        lock (_loadedTrackPathsGate)
        {
            foreach (var kv in _loadedTrackPaths)
            {
                if (string.Equals(kv.Value, filePath, StringComparison.OrdinalIgnoreCase))
                    return kv.Key;
            }
            var id = $"ref-{++_loadedTrackSeq}";
            _loadedTrackPaths[id] = filePath;
            return id;
        }
    }

    private string? ResolveLoadedTrackPath(string sourceId)
    {
        if (string.Equals(sourceId, "primary", StringComparison.Ordinal))
            return _sourcePath ?? _path;
        lock (_loadedTrackPathsGate)
        {
            return _loadedTrackPaths.TryGetValue(sourceId, out var path) ? path : null;
        }
    }

    private void UpdateLoadedTrackPath(string sourceId, string newPath)
    {
        if (string.Equals(sourceId, "primary", StringComparison.Ordinal))
        {
            if (_sourcePath != null && string.Equals(_path, _sourcePath, StringComparison.OrdinalIgnoreCase))
                _path = newPath;
            _sourcePath = newPath;
            _name = Path.GetFileName(newPath);
            Dispatcher.BeginInvoke(new Action(UpdateHostTitle));
            return;
        }
        lock (_loadedTrackPathsGate)
        {
            _loadedTrackPaths[sourceId] = newPath;
        }
    }

    internal static string SanitizeTrackBaseName(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var invalid = Path.GetInvalidFileNameChars();
        var sb = new System.Text.StringBuilder(raw!.Length);
        foreach (var ch in raw.Trim())
        {
            if (char.IsControl(ch) || Array.IndexOf(invalid, ch) >= 0 || ch == '/' || ch == '\\')
                continue;
            sb.Append(ch);
            if (sb.Length >= 120) break;
        }
        var cleaned = sb.ToString().Trim().TrimEnd('.', ' ');
        if (cleaned.Length == 0 || cleaned == "." || cleaned == ".." || OverlayTransfer.IsReservedWindowsDeviceName(cleaned))
            return string.Empty;
        return cleaned;
    }

    private async System.Threading.Tasks.Task RenameTracksAsync(string rawPayload)
    {
        if (_disposed) return;
        var serializer = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = 256 * 1024 };
        string reqId = string.Empty;
        var results = new List<Dictionary<string, object>>();
        try
        {
            if (serializer.DeserializeObject(rawPayload) is not IDictionary<string, object> root)
                return;
            reqId = root.TryGetValue("id", out var rawId) ? Convert.ToString(rawId) ?? string.Empty : string.Empty;
            if (!root.TryGetValue("items", out var rawItemsObj) || rawItemsObj is not object[] rawItems)
            {
                await PostToViewerMessageAsync(ViewerMessages.TrackRenameResult(serializer.Serialize(new Dictionary<string, object>
                {
                    ["id"] = reqId,
                    ["results"] = results,
                })));
                return;
            }

            // Snapshot source paths on the UI thread before performing File.Move on a background worker.
            var plannedMoves = new List<Tuple<string, string, string?>>(rawItems.Length);
            foreach (var entryObj in rawItems)
            {
                if (entryObj is not IDictionary<string, object> entry) continue;
                var sourceId = entry.TryGetValue("sourceId", out var sid) ? Convert.ToString(sid) ?? string.Empty : string.Empty;
                var rawBase = entry.TryGetValue("newBaseName", out var nb) ? Convert.ToString(nb) ?? string.Empty : string.Empty;
                if (string.IsNullOrWhiteSpace(sourceId)) continue;
                plannedMoves.Add(Tuple.Create(sourceId, rawBase, ResolveLoadedTrackPath(sourceId)));
            }

            var succeededRenames = new List<KeyValuePair<string, string>>();
            await System.Threading.Tasks.Task.Run(() =>
            {
                foreach (var move in plannedMoves)
                {
                    var sourceId = move.Item1;
                    var rawBase = move.Item2;
                    var srcPath = move.Item3;
                    if (string.IsNullOrWhiteSpace(srcPath) || !File.Exists(srcPath))
                    {
                        results.Add(new Dictionary<string, object> { ["sourceId"] = sourceId, ["status"] = "missing" });
                        continue;
                    }

                    var oldFileName = Path.GetFileName(srcPath);
                    var dir = Path.GetDirectoryName(srcPath);
                    var ext = Path.GetExtension(srcPath);
                    var safeBase = SanitizeTrackBaseName(rawBase);
                    if (string.IsNullOrEmpty(dir) || string.IsNullOrEmpty(safeBase))
                    {
                        results.Add(new Dictionary<string, object> { ["sourceId"] = sourceId, ["status"] = "invalid", ["oldName"] = oldFileName });
                        continue;
                    }

                    var newFileName = safeBase + ext;
                    if (string.Equals(oldFileName, newFileName, StringComparison.OrdinalIgnoreCase))
                    {
                        results.Add(new Dictionary<string, object> { ["sourceId"] = sourceId, ["status"] = "unchanged", ["oldName"] = oldFileName, ["newName"] = oldFileName });
                        continue;
                    }

                    var destPath = Path.Combine(dir, newFileName);
                    if (File.Exists(destPath))
                    {
                        results.Add(new Dictionary<string, object> { ["sourceId"] = sourceId, ["status"] = "exists", ["oldName"] = oldFileName, ["newName"] = newFileName });
                        continue;
                    }

                    try
                    {
                        File.Move(srcPath, destPath);
                        succeededRenames.Add(new KeyValuePair<string, string>(sourceId, destPath));
                        results.Add(new Dictionary<string, object>
                        {
                            ["sourceId"] = sourceId,
                            ["status"] = "renamed",
                            ["oldName"] = oldFileName,
                            ["newName"] = newFileName,
                        });
                    }
                    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                    {
                        results.Add(new Dictionary<string, object>
                        {
                            ["sourceId"] = sourceId,
                            ["status"] = "error",
                            ["oldName"] = oldFileName,
                            ["newName"] = newFileName,
                            ["detail"] = ex.Message,
                        });
                    }
                }
            });

            // Apply path state mutations and clear stale save approval on the UI thread.
            foreach (var renamed in succeededRenames)
            {
                UpdateLoadedTrackPath(renamed.Key, renamed.Value);
                if (string.Equals(renamed.Key, "primary", StringComparison.Ordinal))
                    ClearApprovedSave();
            }
        }
        catch (Exception ex)
        {
            Log.Event("WARN", "rename", ex.Message);
        }

        if (!_disposed)
        {
            var json = serializer.Serialize(new Dictionary<string, object>
            {
                ["id"] = reqId,
                ["results"] = results,
            });
            await PostToViewerMessageAsync(ViewerMessages.TrackRenameResult(json));
        }
    }

    private static byte[] ReadStreamBounded(Stream source, long maxBytes)
    {
        using var ms = new MemoryStream();
        var buffer = new byte[16 * 1024];
        int read;
        while ((read = source.Read(buffer, 0, buffer.Length)) > 0)
        {
            if (ms.Length + read > maxBytes)
                throw new InvalidDataException("track file exceeds size limit");
            ms.Write(buffer, 0, read);
        }
        return ms.ToArray();
    }
}
