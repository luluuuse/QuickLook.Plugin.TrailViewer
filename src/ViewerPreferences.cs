using QuickLook.Common.Helpers;
using QuickLook.Common.Plugin;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace QuickLook.Plugin.TrailViewer;

internal sealed class TileCacheOptions
{
    private readonly long? _maxBytesOverride;

    internal bool Enabled { get; }
    internal int MaxMegabytes { get; }
    internal int MaxAgeDays { get; }
    internal bool IsUnlimited => !_maxBytesOverride.HasValue && MaxMegabytes <= 0;
    internal long MaxBytes => _maxBytesOverride ?? (MaxMegabytes > 0 ? MaxMegabytes * 1024L * 1024L : 0L);

    internal TileCacheOptions(bool enabled, int maxMegabytes, int maxAgeDays, long? maxBytesOverride = null)
    {
        Enabled = enabled;
        MaxMegabytes = maxMegabytes;
        MaxAgeDays = maxAgeDays;
        _maxBytesOverride = maxBytesOverride;
    }
}

/// <summary>
/// Preferences that must outlive the versioned WebView2 origin. localStorage is partitioned by origin, so an
/// upgrade changed the origin and silently reset "No map" to the online Map layer. This small file is owned by
/// the host plugin instead, and the viewer receives the values in its URL.
/// </summary>
internal static class ViewerPreferences
{
    private const int MaxQueryLength = 4096;
    private const int MaxCustomLayerIdLength = 40;
    private const string CustomLayerPrefix = "custom.";
    private static readonly object Gate = new();

    private static bool IsCustomLayerId(string value)
    {
        if (!value.StartsWith(CustomLayerPrefix, StringComparison.Ordinal)
            || value.Length <= CustomLayerPrefix.Length
            || value.Length > MaxCustomLayerIdLength)
            return false;

        for (var i = CustomLayerPrefix.Length; i < value.Length; i++)
        {
            var ch = value[i];
            var valid = (ch >= 'a' && ch <= 'z')
                || (ch >= 'A' && ch <= 'Z')
                || (ch >= '0' && ch <= '9')
                || ch == '.'
                || ch == '_'
                || ch == '-';
            if (!valid)
                return false;
        }
        return true;
    }

    private static bool IsCloudVoterId(string value)
    {
        if (value.Length < 16 || value.Length > 48)
            return false;
        for (var i = 0; i < value.Length; i++)
        {
            var ch = value[i];
            var isHex = (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f');
            if (!isHex)
                return false;
        }
        return true;
    }

    private static bool IsGlassTintValue(string value)
    {
        if (string.IsNullOrEmpty(value) || value.Length > 6)
            return false;
        return double.TryParse(
                value,
                System.Globalization.NumberStyles.AllowDecimalPoint,
                System.Globalization.CultureInfo.InvariantCulture,
                out var parsed)
            && !double.IsNaN(parsed)
            && !double.IsInfinity(parsed)
            && parsed >= 0.0
            && parsed <= 1.5;
    }

    private static bool IsAllowed(string key, string value)
    {
        if (Allowed.TryGetValue(key, out var allowed) && Array.IndexOf(allowed, value) >= 0)
            return true;
        if (string.Equals(key, "glassTintLight", StringComparison.Ordinal)
            || string.Equals(key, "glassTintDark", StringComparison.Ordinal))
            return IsGlassTintValue(value);
        if (string.Equals(key, "cloudVoter", StringComparison.Ordinal))
            return IsCloudVoterId(value);
        return string.Equals(key, "layer", StringComparison.Ordinal) && IsCustomLayerId(value);
    }

    private static readonly Dictionary<string, string[]> Allowed = new(StringComparer.Ordinal)
    {
        ["lang"] = new[] { "en", "zh" },
        ["theme"] = new[] { "classic", "ios", "nordic", "forest", "slate", "desert", "swiss" },
        ["layer"] = new[]
        {
            // Legacy category values remain readable so an upgrade keeps the user's selected background.
            "map", "terrain", "satellite", "none",
            "road.osm",
            "terrain.cyclosm", "terrain.openHiking", "terrain.openTopo", "terrain.esriNatGeo",
            "satellite.esri", "satellite.esriClarity", "satellite.eoxS2",
        },
        ["pins"] = new[] { "0", "1" },
        ["exportSize"] = new[] { "1:1", "9:16", "4:3" },
        ["exportInk"] = new[] { "black", "white", "swiss" },
        ["exportScrim"] = new[] { "none", "soft" },
        ["exportContent"] = new[] { "full", "track" },
        ["exportProfile"] = new[] { "off", "ele" },
        ["exportFormat"] = new[] { "png", "svg" },
        ["exportSide"] = new[] { "right", "left" },
        ["trackColor"] = new[] { "single", "elevation", "speed", "heartRate" },
        ["tileCache"] = new[] { "0", "1" },
        ["tileCacheMaxMb"] = new[] { "0", "256", "512", "2048" },
        ["tileCacheDays"] = new[] { "0", "7", "30", "90" },
        ["coordSystem"] = new[] { "wgs84", "gcj02" },
        ["unitSystem"] = new[] { "metric", "imperial" },
        ["playbackMarker"] = new[] { "pulse", "hiker", "runner", "cyclist", "ufo", "eagle", "suv" },
        ["recapShare"] = new[] { "0", "1" },
        ["cloudPrompted"] = new[] { "0", "1" },
    };

    private static readonly string FilePath = Path.Combine(
        SettingHelper.LocalDataPath, PluginIdentity.Name, "viewer-settings.txt");
    private static readonly string LegacyFilePath = Path.Combine(
        SettingHelper.LocalDataPath, PluginIdentity.LegacyName, "viewer-settings.txt");

    /// <summary>A stable query string for BuildViewerUrl; ensures a persistent random anonymous voter ID across upgrades.</summary>
    private static int _legacyMigrated;

    private static void EnsureLegacyMigrated()
    {
        if (System.Threading.Interlocked.Exchange(ref _legacyMigrated, 1) == 0)
            MigrateLegacyFile(LegacyFilePath, FilePath);
    }

    public static string Query()
    {
        EnsureLegacyMigrated();
        EnsureCloudVoterId(FilePath);
        return QueryFromFile(FilePath);
    }

    internal static string EnsureCloudVoterId(string path)
    {
        lock (Gate)
        {
            var values = Load(path);
            if (values.TryGetValue("cloudVoter", out var existing) && IsCloudVoterId(existing))
                return existing;
            var created = Guid.NewGuid().ToString("n").Substring(0, 24);
            values["cloudVoter"] = created;
            Save(path, values);
            return created;
        }
    }

    /// <summary>Test seam: the same reader and ordering against a caller-owned settings file.</summary>
    internal static string QueryFromFile(string path)
    {
        lock (Gate)
        {
            var values = Load(path);
            var keys = new List<string>(values.Keys);
            keys.Sort(StringComparer.Ordinal);
            var parts = new List<string>();
            foreach (var key in keys)
                parts.Add(Uri.EscapeDataString(key) + "=" + Uri.EscapeDataString(values[key]));
            return string.Join("&", parts);
        }
    }

    /// <summary>Merges one settings message. Invalid keys and values are ignored rather than trusted.</summary>
    public static void SaveFromQuery(string query)
    {
        EnsureLegacyMigrated();
        SaveFromQueryToFile(query, FilePath);
    }

    internal static bool IsChinese(string? path = null)
    {
        if (path == null)
            EnsureLegacyMigrated();

        lock (Gate)
        {
            var values = Load(path ?? FilePath);
            if (values.TryGetValue("lang", out var savedLang))
                return string.Equals(savedLang, "zh", StringComparison.Ordinal);
            return System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName
                .Equals("zh", StringComparison.OrdinalIgnoreCase);
        }
    }

    internal static string ResolveThemeId(string? path = null)
    {
        if (path == null)
            EnsureLegacyMigrated();

        lock (Gate)
        {
            var values = Load(path ?? FilePath);
            return values.TryGetValue("theme", out var savedTheme) ? savedTheme : "classic";
        }
    }

    internal readonly struct ThemeRgb : IEquatable<ThemeRgb>
    {
        internal byte R { get; }
        internal byte G { get; }
        internal byte B { get; }

        internal ThemeRgb(byte r, byte g, byte b)
        {
            R = r;
            G = g;
            B = b;
        }

        public bool Equals(ThemeRgb other) => R == other.R && G == other.G && B == other.B;
        public override bool Equals(object? obj) => obj is ThemeRgb other && Equals(other);
        public override int GetHashCode() => (R << 16) | (G << 8) | B;
        public static bool operator ==(ThemeRgb left, ThemeRgb right) => left.Equals(right);
        public static bool operator !=(ThemeRgb left, ThemeRgb right) => !left.Equals(right);
    }

    internal static ThemeRgb ResolveBackgroundRgb(string? path = null)
    {
        var theme = ResolveThemeId(path);
        return theme switch
        {
            "swiss" => new ThemeRgb(0xEC, 0xEA, 0xE2),
            "slate" => new ThemeRgb(0x14, 0x1A, 0x22),
            "forest" => new ThemeRgb(0x11, 0x1A, 0x16),
            "nordic" => new ThemeRgb(0xEE, 0xF2, 0xF6),
            "desert" => new ThemeRgb(0x1A, 0x15, 0x12),
            "ios" => ResolveHostTheme(path) == Themes.Light
                ? new ThemeRgb(0xEE, 0xF2, 0xF6)
                : new ThemeRgb(0x11, 0x16, 0x1E),
            _ => new ThemeRgb(0x18, 0x18, 0x18),
        };
    }

    internal static Themes ResolveHostTheme(string? path = null)
    {
        if (path == null)
            EnsureLegacyMigrated();

        lock (Gate)
        {
            var values = Load(path ?? FilePath);
            var theme = values.TryGetValue("theme", out var savedTheme) ? savedTheme : "classic";
            if (string.Equals(theme, "swiss", StringComparison.Ordinal)
                || string.Equals(theme, "nordic", StringComparison.Ordinal))
                return Themes.Light;
            if (!string.Equals(theme, "ios", StringComparison.Ordinal))
                return Themes.Dark;

            var layer = values.TryGetValue("layer", out var savedLayer) ? savedLayer : "satellite.esri";
            if (layer.StartsWith("satellite.", StringComparison.Ordinal)
                || string.Equals(layer, "satellite", StringComparison.Ordinal)
                || string.Equals(layer, "none", StringComparison.Ordinal)
                || layer.IndexOf("dark", StringComparison.OrdinalIgnoreCase) >= 0)
                return Themes.Dark;
            if (layer.StartsWith("road.", StringComparison.Ordinal)
                || layer.StartsWith("terrain.", StringComparison.Ordinal)
                || string.Equals(layer, "map", StringComparison.Ordinal)
                || string.Equals(layer, "terrain", StringComparison.Ordinal))
                return Themes.Light;
            return layer.IndexOf("sat", StringComparison.OrdinalIgnoreCase) >= 0
                || layer.IndexOf("img", StringComparison.OrdinalIgnoreCase) >= 0
                || layer.IndexOf("imagery", StringComparison.OrdinalIgnoreCase) >= 0
                || layer.IndexOf("hybrid", StringComparison.OrdinalIgnoreCase) >= 0
                || layer.IndexOf("photo", StringComparison.OrdinalIgnoreCase) >= 0
                || layer.IndexOf("aerial", StringComparison.OrdinalIgnoreCase) >= 0
                ? Themes.Dark
                : Themes.Light;
        }
    }

    internal static TileCacheOptions ReadTileCacheOptions(string? path = null)
    {
        if (path == null)
            EnsureLegacyMigrated();

        lock (Gate)
        {
            var values = Load(path ?? FilePath);
            var enabled = !values.TryGetValue("tileCache", out var en) || en != "0";
            var maxMb = values.TryGetValue("tileCacheMaxMb", out var mb)
                && int.TryParse(mb, out var parsedMb) ? parsedMb : 512;
            var days = values.TryGetValue("tileCacheDays", out var d)
                && int.TryParse(d, out var parsedDays) ? parsedDays : 30;
            return new TileCacheOptions(enabled, maxMb, days);
        }
    }

    internal static bool MigrateLegacyFile(string legacy, string current)
    {
        lock (Gate)
        {
            if (!File.Exists(legacy) || File.Exists(current)) return false;
            string? temporary = null;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(current) ?? string.Empty);
                temporary = current + "." + Guid.NewGuid().ToString("n") + ".tmp";
                File.Copy(legacy, temporary);
                File.Move(temporary, current);
                temporary = null;
                File.Delete(legacy);
                var legacyDirectory = Path.GetDirectoryName(legacy);
                if (legacyDirectory is { Length: > 0 } && Directory.Exists(legacyDirectory)
                    && !Directory.EnumerateFileSystemEntries(legacyDirectory).Any())
                    Directory.Delete(legacyDirectory);
                return true;
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
            {
                return false;
            }
            finally
            {
                if (temporary != null)
                {
                    try { File.Delete(temporary); }
                    catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException) { }
                }
            }
        }
    }

    /// <summary>Test seam: exercises the production parser and atomic writer without touching user settings.</summary>
    internal static void SaveFromQueryToFile(string query, string path)
    {
        if (string.IsNullOrWhiteSpace(query) || query.Length > MaxQueryLength)
            return;

        lock (Gate)
        {
            var values = Load(path);
            foreach (var part in query.Split('&'))
            {
                var split = part.IndexOf('=');
                if (split <= 0)
                    continue;

                try
                {
                    var key = Uri.UnescapeDataString(part.Substring(0, split));
                    var value = Uri.UnescapeDataString(part.Substring(split + 1).Replace("+", " "));
                    if (IsAllowed(key, value))
                    {
                        values[key] = value;
                    }
                }
                catch (UriFormatException)
                {
                    // A malformed setting is not worth failing a preview over.
                }
            }
            Save(path, values);
        }
    }

    private static string? _cachedPath;
    private static long _cachedWriteTicks = -1;
    private static long _cachedLength = -1;
    private static Dictionary<string, string>? _cachedValues;

    private static Dictionary<string, string> Load(string path)
    {
        try
        {
            var info = new FileInfo(path);
            if (!info.Exists)
            {
                if (string.Equals(_cachedPath, path, StringComparison.OrdinalIgnoreCase))
                {
                    _cachedValues = null;
                    _cachedWriteTicks = -1;
                    _cachedLength = -1;
                }
                return new Dictionary<string, string>(StringComparer.Ordinal);
            }

            var ticks = info.LastWriteTimeUtc.Ticks;
            var length = info.Length;
            if (_cachedValues != null
                && _cachedWriteTicks == ticks
                && _cachedLength == length
                && string.Equals(_cachedPath, path, StringComparison.OrdinalIgnoreCase))
            {
                return new Dictionary<string, string>(_cachedValues, StringComparer.Ordinal);
            }

            var values = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var line in File.ReadAllLines(path, Encoding.UTF8))
            {
                var split = line.IndexOf('=');
                if (split <= 0)
                    continue;

                var key = line.Substring(0, split);
                var value = line.Substring(split + 1);
                if (IsAllowed(key, value))
                {
                    values[key] = value;
                }
            }
            _cachedPath = path;
            _cachedWriteTicks = ticks;
            _cachedLength = length;
            _cachedValues = new Dictionary<string, string>(values, StringComparer.Ordinal);
            return values;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Defaults are safe: the page starts in Map and still works.
            return new Dictionary<string, string>(StringComparer.Ordinal);
        }
    }

    private static void Save(string path, Dictionary<string, string> values)
    {
        try
        {
            var directory = Path.GetDirectoryName(path);
            if (string.IsNullOrEmpty(directory))
                return;
            Directory.CreateDirectory(directory);
            var keys = new List<string>(values.Keys);
            keys.Sort(StringComparer.Ordinal);
            var lines = new string[keys.Count];
            for (var i = 0; i < keys.Count; i++)
                lines[i] = keys[i] + "=" + values[keys[i]];

            AtomicFile.WriteText(path, string.Join(Environment.NewLine, lines) + Environment.NewLine);
            var info = new FileInfo(path);
            _cachedPath = path;
            _cachedWriteTicks = info.Exists ? info.LastWriteTimeUtc.Ticks : -1;
            _cachedLength = info.Exists ? info.Length : -1;
            _cachedValues = new Dictionary<string, string>(values, StringComparer.Ordinal);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Preference persistence must never break the preview.
        }
    }
}
