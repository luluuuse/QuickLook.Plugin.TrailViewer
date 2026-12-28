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
        if (_disposed)
            return;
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


    private static bool IsEnglishMessage(string message) =>
        message.EndsWith("\ten", StringComparison.Ordinal);

    private void SaveViewerSettings(string query)
    {
        if (_disposed) return;
        var previous = _tileCacheOptions;
        ViewerPreferences.SaveFromQuery(query);
        var nextHostTheme = ViewerPreferences.ResolveHostTheme();
        var nextBg = ViewerPreferences.ResolveBackgroundRgb();
        var hostThemeChanged = nextHostTheme != _hostTheme;
        var bgChanged = nextBg != _lastBg;
        if (hostThemeChanged || bgChanged)
        {
            _hostTheme = nextHostTheme;
            _lastBg = nextBg;
            if (!_disposed)
            {
                _ = Dispatcher.BeginInvoke(new Action(() =>
                {
                    if (!_disposed)
                    {
                        if (bgChanged)
                        {
                            var bgBrush = new System.Windows.Media.SolidColorBrush(
                                System.Windows.Media.Color.FromRgb(nextBg.R, nextBg.G, nextBg.B));
                            bgBrush.Freeze();
                            Background = bgBrush;
                            if (_webView != null)
                            {
                                _webView.DefaultBackgroundColor = System.Drawing.Color.FromArgb(255, nextBg.R, nextBg.G, nextBg.B);
                            }
                        }
                        if (hostThemeChanged)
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
        if (_disposed) return;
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
        if (_disposed) return;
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
}
