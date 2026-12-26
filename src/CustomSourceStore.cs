using QuickLook.Common.Helpers;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace QuickLook.Plugin.TrailViewer;

/// <summary>
/// Durable custom tile sources. WebView localStorage belongs to a content-hashed origin and therefore changes
/// between plugin builds; this file stays beside the other user preferences and survives a normal overwrite update.
/// </summary>
internal static class CustomSourceStore
{
    private const int MaxEntries = 20;
    private const int MaxJsonLength = 128 * 1024;
    private const int MaxUrlLength = 2048;
    private const int MaxNameLength = 60;
    private const int MaxAttributionLength = 200;
    private static readonly object Gate = new();
    private static JavaScriptSerializer CreateSerializer() => new()
    {
        MaxJsonLength = MaxJsonLength,
        RecursionLimit = 100,
    };

    private static readonly string EncryptedFilePath = Path.Combine(
        SettingHelper.LocalDataPath, PluginIdentity.Name, "secrets", "custom-sources.bin");

    private static readonly string LegacyPlaintextFilePath = Path.Combine(
        SettingHelper.LocalDataPath, PluginIdentity.Name, "custom-sources.json");

    public static string? LoadJson()
    {
        var encrypted = LoadJsonFromFile(EncryptedFilePath);
        if (encrypted != null)
            return encrypted;

        if (!File.Exists(LegacyPlaintextFilePath))
            return null;

        var legacy = LoadJsonFromFile(LegacyPlaintextFilePath);
        if (legacy != null && SaveJsonToFile(legacy, EncryptedFilePath))
        {
            try { File.Delete(LegacyPlaintextFilePath); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }
        return legacy;
    }

    public static bool SaveJson(string json)
    {
        return SaveJsonToFile(json, EncryptedFilePath);
    }

    internal static string? LoadJsonFromFile(string path)
    {
        lock (Gate)
        {
            try
            {
                if (!File.Exists(path) || new FileInfo(path).Length > MaxJsonLength * 2)
                    return null;
                var rawBytes = File.ReadAllBytes(path);
                if (rawBytes.Length == 0)
                    return null;

                string? json = null;
                try
                {
                    var plain = ProtectedData.Unprotect(rawBytes, null, DataProtectionScope.CurrentUser);
                    try
                    {
                        json = Encoding.UTF8.GetString(plain);
                    }
                    finally
                    {
                        Array.Clear(plain, 0, plain.Length);
                    }
                }
                catch (CryptographicException)
                {
                    // Fallback for legacy plaintext JSON files (e.g. pre-encryption custom-sources.json).
                    var text = Encoding.UTF8.GetString(rawBytes);
                    if (text.TrimStart().StartsWith("[", StringComparison.Ordinal))
                        json = text;
                }

                return json != null && json.Length <= MaxJsonLength ? Normalize(json) : null;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException
                or ArgumentException or InvalidOperationException)
            {
                return null;
            }
        }
    }

    internal static bool SaveJsonToFile(string json, string path)
    {
        if (string.IsNullOrWhiteSpace(json) || Encoding.UTF8.GetByteCount(json) > MaxJsonLength)
            return false;

        string? normalized;
        try
        {
            normalized = Normalize(json);
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
        {
            return false;
        }
        if (normalized == null || Encoding.UTF8.GetByteCount(normalized) > MaxJsonLength)
            return false;

        lock (Gate)
        {
            try
            {
                var directory = Path.GetDirectoryName(path);
                if (string.IsNullOrEmpty(directory))
                    return false;
                Directory.CreateDirectory(directory);
                var plain = Encoding.UTF8.GetBytes(normalized);
                byte[] encrypted;
                try
                {
                    encrypted = ProtectedData.Protect(plain, null, DataProtectionScope.CurrentUser);
                }
                finally
                {
                    Array.Clear(plain, 0, plain.Length);
                }
                AtomicFile.WriteBytes(path, encrypted);
                return true;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or CryptographicException)
            {
                return false;
            }
        }
    }

    private static string? Normalize(string json)
    {
        var serializer = CreateSerializer();
        if (!(serializer.DeserializeObject(json) is object[] raw))
            return null;

        var entries = new List<Dictionary<string, object>>();
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in raw.Take(MaxEntries))
        {
            if (!(item is IDictionary<string, object> source))
                continue;

            var url = Text(source, "url", MaxUrlLength);
            if (!IsValidTemplateUrl(url))
                continue;

            var id = Text(source, "id", 40);
            if (string.IsNullOrEmpty(id)
                || !id.StartsWith("custom.", StringComparison.Ordinal)
                || !ids.Add(id))
                continue;

            var name = Text(source, "name", MaxNameLength);
            if (string.IsNullOrEmpty(name))
                name = "Source " + (entries.Count + 1).ToString(CultureInfo.InvariantCulture);
            var minZoom = Number(source, "minZoom", 1, 0, 22);
            var maxZoom = Number(source, "maxZoom", 19, 0, 22);
            var tileSize = Number(source, "tileSize", 256, 256, 512);
            if (tileSize != 256 && tileSize != 512)
                tileSize = 256;
            var subdomains = new string(Text(source, "subdomains", 16)
                .Where(char.IsLetterOrDigit).ToArray());
            var rawCrs = Text(source, "crs", 16);
            var rawCategory = Text(source, "category", 16);
            var presetId = Text(source, "presetId", 40);
            var overlayUrl = Text(source, "overlayUrl", MaxUrlLength);
            var entry = new Dictionary<string, object>(StringComparer.Ordinal)
            {
                ["id"] = id,
                ["name"] = name,
                ["url"] = url,
                ["tileSize"] = tileSize,
                ["minZoom"] = Math.Min(minZoom, maxZoom),
                ["maxZoom"] = Math.Max(minZoom, maxZoom),
                ["subdomains"] = subdomains,
                ["attribution"] = Text(source, "attribution", MaxAttributionLength),
                ["tms"] = source.TryGetValue("tms", out var tms) && tms is bool enabled && enabled,
            };
            if (!string.IsNullOrEmpty(presetId))
                entry["presetId"] = presetId;
            if (!string.IsNullOrEmpty(overlayUrl) && IsValidTemplateUrl(overlayUrl))
                entry["overlayUrl"] = overlayUrl;
            if (string.Equals(rawCategory, "road", StringComparison.OrdinalIgnoreCase)
                || string.Equals(rawCategory, "terrain", StringComparison.OrdinalIgnoreCase)
                || string.Equals(rawCategory, "satellite", StringComparison.OrdinalIgnoreCase)
                || string.Equals(rawCategory, "custom", StringComparison.OrdinalIgnoreCase))
            {
                entry["category"] = rawCategory.ToLowerInvariant();
            }
            if (string.Equals(rawCrs, "gcj02", StringComparison.OrdinalIgnoreCase))
                entry["crs"] = "gcj02";
            else if (string.Equals(rawCrs, "wgs84", StringComparison.OrdinalIgnoreCase))
                entry["crs"] = "wgs84";
            entries.Add(entry);
        }
        return serializer.Serialize(entries);
    }

    private static bool IsValidTemplateUrl(string url)
    {
        if (!url.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            || !url.Contains("{x}") || !url.Contains("{y}") || !url.Contains("{z}")
            || url.Any(char.IsWhiteSpace))
        {
            return false;
        }

        var authorityStart = "https://".Length;
        var authorityEnd = url.IndexOfAny(new[] { '/', '?', '#' }, authorityStart);
        var authority = authorityEnd >= 0 ? url.Substring(authorityStart, authorityEnd - authorityStart) : url.Substring(authorityStart);
        if (authority.IndexOf("{x}", StringComparison.OrdinalIgnoreCase) >= 0
            || authority.IndexOf("{y}", StringComparison.OrdinalIgnoreCase) >= 0
            || authority.IndexOf("{z}", StringComparison.OrdinalIgnoreCase) >= 0)
        {
            return false;
        }

        var candidate = url
            .Replace("{z}", "1")
            .Replace("{x}", "1")
            .Replace("{y}", "1")
            .Replace("{s}", "0")
            .Replace("{S}", "0");
        if (!Uri.TryCreate(candidate, UriKind.Absolute, out var parsed)
            || !string.Equals(parsed.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)
            || !string.IsNullOrEmpty(parsed.UserInfo)
            || string.IsNullOrEmpty(parsed.DnsSafeHost)
            || parsed.DnsSafeHost.IndexOf('.') < 0
            || parsed.DnsSafeHost.Equals("localhost", StringComparison.OrdinalIgnoreCase)
            || parsed.DnsSafeHost.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase)
            || parsed.IsLoopback)
        {
            return false;
        }

        if (IPAddress.TryParse(parsed.DnsSafeHost, out var literalIp))
        {
            if (AttachmentExport.IsBlocked(literalIp)
                || authority.IndexOf("{s}", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return false;
            }
        }

        return true;
    }

    private static string Text(IDictionary<string, object> source, string key, int maximum)
    {
        if (!source.TryGetValue(key, out var value) || value == null)
            return string.Empty;
        var text = Convert.ToString(value, CultureInfo.InvariantCulture) ?? string.Empty;
        text = new string(text.Where(character => !char.IsControl(character)).ToArray()).Trim();
        return text.Length <= maximum ? text : text.Substring(0, maximum);
    }

    private static int Number(
        IDictionary<string, object> source, string key, int fallback, int minimum, int maximum)
    {
        if (!source.TryGetValue(key, out var value) || value == null)
            return fallback;
        try
        {
            return Math.Max(minimum, Math.Min(maximum, Convert.ToInt32(value, CultureInfo.InvariantCulture)));
        }
        catch (Exception ex) when (ex is FormatException or InvalidCastException or OverflowException)
        {
            return fallback;
        }
    }
}
