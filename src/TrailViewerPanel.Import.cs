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
            if (parts.Length >= 3)
            {
                try
                {
                    if (int.TryParse(Uri.UnescapeDataString(parts[2]), out var parsedNeed) && parsedNeed >= 1 && parsedNeed <= 20)
                        minRecapNeed = parsedNeed;
                }
                catch (UriFormatException)
                {
                    // Keep default threshold when query argument has malformed percent-encoding.
                }
            }

            TrackPickerDialog.MultiPickResult pickResult;
            using (BeginModalTextInput())
            {
                var titleOverride = isRecap
                    ? (english
                        ? $"TrailViewer · Select tracks for Annual Recap (at least {minRecapNeed} more)"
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
            {
                if (!_disposed)
                    _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 1, "", "file not found"));
                return;
            }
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
            if (!_disposed)
                _ = PostToViewerMessageAsync(ViewerMessages.TrackImportResult(id, 1, "", "unsupported import mode"));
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
