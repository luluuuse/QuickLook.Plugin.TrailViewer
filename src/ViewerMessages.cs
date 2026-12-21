using System;
using System.Text;

namespace QuickLook.Plugin.TrailViewer;

/// <summary>Host-to-page callbacks use the WebMessage transport so values never become script source.</summary>
internal static class ViewerMessages
{
    internal static string ClipboardResult(string id, bool ok, string detail) =>
        $"clipboardResult\t{id}\t{(ok ? 1 : 0)}\t{Encode(detail)}";

    internal static string AttachmentResume(AttachmentResumeResult result) =>
        $"attachmentResume\t{result.Batch}\t{string.Join(",", result.Completed)}\t{Encode(result.Folder)}";

    internal static string AttachmentResumeFailure(string batch) =>
        $"attachmentResume\t{batch}\t\t";

    internal static string AttachmentResult(AttachmentResult result) =>
        $"attachmentResult\t{result.Batch}\t{result.Index}\t{(result.Ok ? 1 : 0)}"
        + $"\t{Encode(result.Path)}\t{Encode(result.Detail)}";

    internal static string OverlayExported(string path) => $"overlayExported\t{Encode(path)}";

    internal static string OverlayFailed(string detail) => $"overlayFailed\t{Encode(detail)}";

    internal static string OverlayClipboardResult(string id, bool ok) =>
        $"overlayClipboardResult\t{id}\t{(ok ? 1 : 0)}";

    internal static string SetTiandituKey(string? key) => $"setTiandituKey\t{Encode(key ?? string.Empty)}";

    internal static string PressKey(string key) => $"pressKey\t{Encode(key)}";

    internal static string HostAction(string action) => $"hostAction\t{Encode(action)}";

    internal static string TileCacheStats(long totalBytes, int tileCount) =>
        $"tileCacheStats\t{totalBytes}\t{tileCount}";

    internal static string TileCacheCleared(long totalBytes, int tileCount) =>
        $"tileCacheCleared\t{totalBytes}\t{tileCount}";

    internal static string TrackSaveResult(string id, int statusCode, string path, string detail) =>
        $"trackSaveResult\t{id}\t{statusCode}\t{Encode(path)}\t{Encode(detail)}";

    internal static string TrackSaveProgress(string id, int completed, int total, int failed) =>
        $"trackSaveProgress\t{id}\t{completed}\t{total}\t{failed}";

    internal static string NodeProbeResult(string id, bool ok, int elapsedMs, string reason) =>
        $"nodeProbeResult\t{id}\t{(ok ? 1 : 0)}\t{elapsedMs}\t{Encode(reason)}";

    internal static string TrackImportList(string id, string json) =>
        $"trackImportList\t{id}\t{EncodeBase64Utf8(json)}";

    internal static string TrackImportChunk(string id, int index, int total, string base64Chunk) =>
        $"trackImportChunk\t{id}\t{index}\t{total}\t{base64Chunk}";

    internal static string TrackImportItem(
        string id,
        int index,
        int total,
        int statusCode,
        string name,
        string sourceId,
        string detail) =>
        $"trackImportItem\t{id}\t{index}\t{total}\t{statusCode}\t{Encode(name)}\t{Encode(sourceId)}\t{Encode(detail)}";

    internal static string TrackImportResult(string id, int statusCode, string name, string detail) =>
        $"trackImportResult\t{id}\t{statusCode}\t{Encode(name)}\t{Encode(detail)}";

    internal static string UpdateStatus(string json) =>
        $"updateStatus\t{EncodeBase64Utf8(json)}";

    internal static string UpdateDownloadProgress(long downloaded, long total) =>
        $"updateProgress\t{downloaded}\t{total}";

    internal static string UpdateDownloadResult(bool ok, string detail) =>
        $"updateDownloadResult\t{(ok ? 1 : 0)}\t{Encode(detail)}";

    internal static string RecapPeaksData(string json) =>
        $"recapPeaksData\t{EncodeBase64Utf8(json)}";

    internal static string TrackRenameResult(string json) =>
        $"trackRenameResult\t{EncodeBase64Utf8(json)}";

    private static string Encode(string value) => Uri.EscapeDataString(value ?? "");

    private static string EncodeBase64Utf8(string value) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes(value ?? ""));
}
