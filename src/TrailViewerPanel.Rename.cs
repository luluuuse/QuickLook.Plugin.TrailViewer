using Microsoft.Web.WebView2.Core;
using QuickLook.Common.Helpers;
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Security;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows;

namespace QuickLook.Plugin.TrailViewer;

internal sealed partial class TrailViewerPanel
{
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
            if (!string.IsNullOrEmpty(_fileRoot))
            {
                _attachments?.Dispose();
                _attachments = new AttachmentExport(newPath, _fileRoot);
            }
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

    internal static string CleanTrackInternalName(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var sb = new StringBuilder(Math.Min(raw!.Length, 120));
        foreach (var ch in raw.Trim())
        {
            if (char.IsControl(ch)) continue;
            sb.Append(ch);
            if (sb.Length >= 120) break;
        }
        return sb.ToString().Trim();
    }

    private readonly struct XmlIgnoredSpan
    {
        internal readonly int Start;
        internal readonly int End;

        internal XmlIgnoredSpan(int start, int end)
        {
            Start = start;
            End = end;
        }
    }

    private static List<XmlIgnoredSpan> FindIgnoredXmlSpans(string xml)
    {
        var spans = new List<XmlIgnoredSpan>();
        var idx = 0;
        var len = xml.Length;
        while (idx < len)
        {
            var lt = xml.IndexOf('<', idx);
            if (lt < 0 || lt + 3 >= len) break;
            if (xml[lt + 1] == '!')
            {
                if (string.CompareOrdinal(xml, lt, "<!--", 0, 4) == 0)
                {
                    var end = xml.IndexOf("-->", lt + 4, StringComparison.Ordinal);
                    var spanEnd = end >= 0 ? end + 3 : len;
                    spans.Add(new XmlIgnoredSpan(lt, spanEnd));
                    idx = spanEnd;
                    continue;
                }
                if (lt + 9 <= len && string.CompareOrdinal(xml, lt, "<![CDATA[", 0, 9) == 0)
                {
                    var end = xml.IndexOf("]]>", lt + 9, StringComparison.Ordinal);
                    var spanEnd = end >= 0 ? end + 3 : len;
                    spans.Add(new XmlIgnoredSpan(lt, spanEnd));
                    idx = spanEnd;
                    continue;
                }
            }
            idx = lt + 1;
        }
        return spans;
    }

    private static bool IsInsideSpans(List<XmlIgnoredSpan> spans, int position)
    {
        for (var i = 0; i < spans.Count; i++)
        {
            if (position < spans[i].Start) return false;
            if (position < spans[i].End) return true;
        }
        return false;
    }

    private static Match? MatchOutsideIgnored(string xml, int startIndex, int length, string pattern, List<XmlIgnoredSpan> ignored)
    {
        var regex = new Regex(pattern, RegexOptions.IgnoreCase);
        var match = regex.Match(xml, startIndex, length);
        while (match.Success)
        {
            if (!IsInsideSpans(ignored, match.Index))
                return match;
            var nextPos = match.Index + Math.Max(1, match.Length);
            if (nextPos >= startIndex + length) break;
            match = regex.Match(xml, nextPos, (startIndex + length) - nextPos);
        }
        return null;
    }

    private static string? ReplaceOrInsertDirectName(
        string xml,
        string containerTag,
        string stopTagsPattern,
        string escapedName,
        bool allowInsert,
        List<XmlIgnoredSpan> ignored)
    {
        var openMatch = MatchOutsideIgnored(
            xml,
            0,
            xml.Length,
            $@"<\s*(?:[\w.-]+:)?{containerTag}\b[^>]*>",
            ignored);
        if (openMatch == null) return null;

        var startPos = openMatch.Index + openMatch.Length;
        var scanLen = Math.Min(xml.Length - startPos, 65536);
        var stopMatch = MatchOutsideIgnored(
            xml,
            startPos,
            scanLen,
            $@"<\s*/\s*(?:[\w.-]+:)?{containerTag}\s*>|<\s*(?:[\w.-]+:)?(?:{stopTagsPattern})\b",
            ignored);
        var limitLen = stopMatch != null ? (stopMatch.Index - startPos) : Math.Min(xml.Length - startPos, 16384);

        var nameMatch = MatchOutsideIgnored(
            xml,
            startPos,
            limitLen,
            @"<\s*(?:[\w.-]+:)?name\b[^>]*>[\s\S]*?<\s*/\s*(?:[\w.-]+:)?name\s*>|<\s*(?:[\w.-]+:)?name\b[^>]*/>",
            ignored);
        if (nameMatch != null)
        {
            var absStart = nameMatch.Index;
            return xml.Substring(0, absStart)
                + $"<name>{escapedName}</name>"
                + xml.Substring(absStart + nameMatch.Length);
        }

        if (!allowInsert) return null;
        return xml.Substring(0, startPos)
            + $"\n    <name>{escapedName}</name>"
            + xml.Substring(startPos);
    }

    internal static bool TryUpdateXmlTrackName(string filePath, string? newName)
    {
        var cleanName = CleanTrackInternalName(newName);
        if (string.IsNullOrEmpty(cleanName) || string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
            return false;

        var ext = Path.GetExtension(filePath);
        var isKml = string.Equals(ext, ".kml", StringComparison.OrdinalIgnoreCase);
        var isGpx = string.Equals(ext, ".gpx", StringComparison.OrdinalIgnoreCase);
        if (!isKml && !isGpx) return false;

        try
        {
            var info = new FileInfo(filePath);
            if (info.Length == 0 || info.Length > 64L * 1024 * 1024)
                return false;

            var xml = File.ReadAllText(filePath, Encoding.UTF8);
            var ignored = FindIgnoredXmlSpans(xml);
            var escaped = SecurityElement.Escape(cleanName) ?? cleanName;
            string? updated = null;

            if (isKml)
            {
                updated = ReplaceOrInsertDirectName(
                    xml,
                    "Document",
                    "Folder|Placemark|Style|StyleMap|NetworkLink|GroundOverlay|ScreenOverlay",
                    escaped,
                    allowInsert: true,
                    ignored)
                    ?? ReplaceOrInsertDirectName(
                        xml,
                        "Placemark",
                        "Point|LineString|Polygon|MultiGeometry|Track",
                        escaped,
                        allowInsert: true,
                        ignored);
            }
            else
            {
                updated = ReplaceOrInsertDirectName(xml, "metadata", "bounds|link|author|copyright|extensions", escaped, allowInsert: false, ignored)
                    ?? ReplaceOrInsertDirectName(xml, "gpx", "metadata|wpt|rte|trk|extensions", escaped, allowInsert: false, ignored)
                    ?? ReplaceOrInsertDirectName(xml, "trk", "trkseg|extensions", escaped, allowInsert: true, ignored)
                    ?? ReplaceOrInsertDirectName(xml, "rte", "rtept|extensions", escaped, allowInsert: true, ignored);
            }

            if (updated == null || string.Equals(updated, xml, StringComparison.Ordinal))
                return false;

            AtomicFile.WriteText(filePath, updated);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return false;
        }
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
            var plannedMoves = new List<Tuple<string, string, string?, string>>(rawItems.Length);
            foreach (var entryObj in rawItems)
            {
                if (entryObj is not IDictionary<string, object> entry) continue;
                var sourceId = entry.TryGetValue("sourceId", out var sid) ? Convert.ToString(sid) ?? string.Empty : string.Empty;
                var rawBase = entry.TryGetValue("newBaseName", out var nb) ? Convert.ToString(nb) ?? string.Empty : string.Empty;
                var rawTrackName = entry.TryGetValue("trackName", out var tn) ? Convert.ToString(tn) ?? string.Empty : string.Empty;
                if (string.IsNullOrWhiteSpace(sourceId)) continue;
                plannedMoves.Add(Tuple.Create(sourceId, rawBase, ResolveLoadedTrackPath(sourceId), rawTrackName));
            }

            var succeededRenames = new List<KeyValuePair<string, string>>();
            await System.Threading.Tasks.Task.Run(() =>
            {
                foreach (var move in plannedMoves)
                {
                    var sourceId = move.Item1;
                    var rawBase = move.Item2;
                    var srcPath = move.Item3;
                    var trackName = move.Item4;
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
                        if (!string.IsNullOrWhiteSpace(trackName))
                            TryUpdateXmlTrackName(destPath, trackName);
                        succeededRenames.Add(new KeyValuePair<string, string>(sourceId, destPath));
                        results.Add(new Dictionary<string, object>
                        {
                            ["sourceId"] = sourceId,
                            ["status"] = "renamed",
                            ["oldName"] = oldFileName,
                            ["newName"] = newFileName,
                        });
                    }
                    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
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

            if (_disposed)
                return;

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
}
