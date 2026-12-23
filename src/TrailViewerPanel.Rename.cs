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
}
