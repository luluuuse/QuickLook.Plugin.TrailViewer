using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Data;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace QuickLook.Plugin.TrailViewer;

/// <summary>
/// Pure WPF GPX/KML picker (light/dark adaptive) that avoids Windows Shell/ExplorerBrowser controls
/// so browsing folders and selecting files never triggers QuickLook's background preview switching.
/// </summary>
internal static partial class TrackPickerDialog
{
    private sealed class QuickLocation
    {
        internal string Label { get; }
        internal string Path { get; }

        internal QuickLocation(string label, string path)
        {
            Label = label;
            Path = path;
        }

        public override string ToString() => Label;
    }

    private sealed class PickerEntry
    {
        internal bool IsDirectory { get; }
        internal string Name { get; }
        internal string FullPath { get; }
        internal string Meta { get; }
        internal long SizeBytes { get; }

        internal PickerEntry(bool isDirectory, string name, string fullPath, string meta, long sizeBytes = 0)
        {
            IsDirectory = isDirectory;
            Name = name;
            FullPath = fullPath;
            Meta = meta;
            SizeBytes = sizeBytes;
        }
    }

    private static readonly string[] AppendExtensions = { ".gpx", ".kml" };
    private static readonly string[] AllTrackExtensions = { ".gpx", ".kml", ".kmz", ".fit", ".tcx", ".geojson" };


    internal sealed class MultiPickResult
    {
        internal List<string> Paths { get; }
        internal bool OpenRecap { get; }

        internal MultiPickResult(List<string> paths, bool openRecap)
        {
            Paths = paths;
            OpenRecap = openRecap;
        }
    }


    internal sealed class SavePickResult
    {
        internal string Path { get; }
        internal string Format { get; }

        internal SavePickResult(string path, string format)
        {
            Path = path;
            Format = format;
        }
    }

    private sealed class SaveFormatOption
    {
        internal string Id { get; }
        internal string Extension { get; }
        internal string Label { get; }

        internal SaveFormatOption(string id, string extension, string label)
        {
            Id = id;
            Extension = extension;
            Label = label;
        }

        public override string ToString() => Label;
    }

    private static readonly SaveFormatOption[] SaveFormatOptions =
    {
        new("gpx", ".gpx", "GPX (.gpx)"),
        new("kml", ".kml", "KML (.kml)"),
        new("kmz", ".kmz", "KMZ (.kmz)"),
        new("geojson", ".geojson", "GeoJSON (.geojson)"),
        new("tcx", ".tcx", "TCX (.tcx)"),
        new("csv", ".csv", "CSV (.csv)"),
    };


    private static bool IsTrackExtension(string? fileName)
    {
        if (string.IsNullOrEmpty(fileName)) return false;
        var ext = Path.GetExtension(fileName);
        foreach (var allowed in AllTrackExtensions)
        {
            if (string.Equals(ext, allowed, StringComparison.OrdinalIgnoreCase))
                return true;
        }
        return false;
    }


    private static List<PickerEntry> ReadDirectoryEntries(
        string directory,
        string excludeFullPath,
        bool english,
        bool allowAllFormats)
    {
        var folders = new List<PickerEntry>();
        var files = new List<PickerEntry>();
        try
        {
            foreach (var dir in Directory.EnumerateDirectories(directory))
            {
                try
                {
                    var info = new DirectoryInfo(dir);
                    if ((info.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0)
                        continue;
                    folders.Add(new PickerEntry(
                        true,
                        info.Name,
                        info.FullName,
                        english ? "Folder" : "文件夹"));
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    // Skip inaccessible folders.
                }
            }

            var allowedExtensions = allowAllFormats ? AllTrackExtensions : AppendExtensions;
            foreach (var file in Directory.EnumerateFiles(directory))
            {
                var ext = Path.GetExtension(file);
                var matched = false;
                foreach (var allowed in allowedExtensions)
                {
                    if (string.Equals(ext, allowed, StringComparison.OrdinalIgnoreCase))
                    {
                        matched = true;
                        break;
                    }
                }
                if (!matched)
                    continue;
                var full = SafeFullPath(file);
                if (!string.IsNullOrEmpty(excludeFullPath)
                    && string.Equals(full, excludeFullPath, StringComparison.OrdinalIgnoreCase))
                    continue;
                try
                {
                    var info = new FileInfo(file);
                    if (!info.Exists || (info.Attributes & FileAttributes.Hidden) != 0)
                        continue;
                    var tag = ext.TrimStart('.').ToUpperInvariant();
                    files.Add(new PickerEntry(
                        false,
                        info.Name,
                        info.FullName,
                        $"{tag} · {FormatBytes(info.Length)}",
                        info.Length));
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    // Skip unreadable files.
                }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Return whatever was readable.
        }

        folders.Sort((a, b) => string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase));
        files.Sort((a, b) => string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase));
        folders.AddRange(files);
        return folders;
    }

    private static List<QuickLocation> BuildQuickLocations(string currentDir, bool english)
    {
        var list = new List<QuickLocation>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        void TryAdd(string label, string? path)
        {
            if (string.IsNullOrWhiteSpace(path) || !Directory.Exists(path))
                return;
            var normalized = path!.TrimEnd('\\');
            if (normalized.Length == 2 && normalized[1] == ':')
                normalized += "\\";
            if (seen.Add(normalized))
                list.Add(new QuickLocation(label, normalized));
        }

        TryAdd(english ? "Current folder" : "当前目录", currentDir);
        TryAdd(english ? "Desktop" : "桌面", Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
        TryAdd(
            english ? "Downloads" : "下载",
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"));
        TryAdd(english ? "Documents" : "文档", Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments));

        try
        {
            foreach (var drive in DriveInfo.GetDrives())
            {
                if (!drive.IsReady) continue;
                TryAdd(drive.Name, drive.RootDirectory.FullName);
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Ignore drive enumeration failures.
        }

        return list;
    }

    private static string ResolveInitialDirectory(string? candidate)
    {
        if (!string.IsNullOrWhiteSpace(candidate) && Directory.Exists(candidate))
            return Path.GetFullPath(candidate!);
        var docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        return Directory.Exists(docs) ? docs : Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    }

    private static string SafeFullPath(string path)
    {
        try
        {
            return Path.GetFullPath(path);
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return path;
        }
    }

    private static string FormatBytes(long bytes)
    {
        if (bytes >= 1024L * 1024L)
            return (bytes / (1024.0 * 1024.0)).ToString("0.00", CultureInfo.InvariantCulture) + " MB";
        if (bytes >= 1024L)
            return Math.Max(1, (int)Math.Round(bytes / 1024.0)).ToString(CultureInfo.InvariantCulture) + " KB";
        return bytes.ToString(CultureInfo.InvariantCulture) + " B";
    }
}
