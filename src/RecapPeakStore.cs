using QuickLook.Common.Helpers;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace QuickLook.Plugin.TrailViewer;

/// <summary>
/// Durable Annual Recap peak names, online peak cache, and personal learned peaks.
/// WebView localStorage is bound to a content-hashed virtual host origin that rotates across plugin builds;
/// storing this JSON beside other user preferences ensures manual edits and AI batch imports survive updates.
/// </summary>
internal static class RecapPeakStore
{
    private const int MaxJsonLength = 512 * 1024;
    private const int MaxCustomNameEntries = 2000;
    private const int MaxPeakCacheEntries = 2000;
    private const int MaxPersonalPeakEntries = 600;
    private const int MaxRouteFingerprintEntries = 400;
    private const int MaxCloudSentEntries = 800;
    private const int MaxKeyLength = 240;
    private const int MaxNameLength = 80;
    private static readonly object Gate = new();

    private static JavaScriptSerializer CreateSerializer() => new()
    {
        MaxJsonLength = MaxJsonLength,
        RecursionLimit = 64,
    };

    private static readonly string FilePath = Path.Combine(
        SettingHelper.LocalDataPath, PluginIdentity.Name, "recap-peaks.json");

    public static string? LoadJson()
    {
        return LoadJsonFromFile(FilePath);
    }

    public static bool SaveJson(string json)
    {
        return SaveJsonToFile(json, FilePath);
    }

    internal static string? LoadJsonFromFile(string path)
    {
        lock (Gate)
        {
            try
            {
                if (!File.Exists(path) || new FileInfo(path).Length > MaxJsonLength)
                    return null;
                var json = File.ReadAllText(path, Encoding.UTF8);
                return json.Length <= MaxJsonLength ? Normalize(json) : null;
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
                AtomicFile.WriteText(path, normalized);
                return true;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                return false;
            }
        }
    }

    private static string? Normalize(string json)
    {
        var serializer = CreateSerializer();
        if (serializer.DeserializeObject(json) is not IDictionary<string, object> root)
            return null;

        var customNames = new Dictionary<string, string>(StringComparer.Ordinal);
        if (root.TryGetValue("customNames", out var rawCustom)
            && rawCustom is IDictionary<string, object> customDict)
        {
            foreach (var kv in customDict)
            {
                if (customNames.Count >= MaxCustomNameEntries) break;
                var k = CleanText(kv.Key, MaxKeyLength);
                var v = CleanText(kv.Value as string, MaxNameLength);
                if (k.Length > 0 && v.Length > 0)
                    customNames[k] = v;
            }
        }

        var peakCache = new Dictionary<string, Dictionary<string, string>>(StringComparer.Ordinal);
        if (root.TryGetValue("peakCache", out var rawCache)
            && rawCache is IDictionary<string, object> cacheDict)
        {
            foreach (var kv in cacheDict)
            {
                if (peakCache.Count >= MaxPeakCacheEntries) break;
                var k = CleanText(kv.Key, 48);
                if (k.Length == 0 || kv.Value is not IDictionary<string, object> entry) continue;
                var zh = entry.TryGetValue("zh", out var rawZh) ? CleanText(rawZh as string, MaxNameLength) : string.Empty;
                if (zh.Length == 0) continue;
                var en = entry.TryGetValue("en", out var rawEn) ? CleanText(rawEn as string, MaxNameLength) : string.Empty;
                peakCache[k] = new Dictionary<string, string>(StringComparer.Ordinal)
                {
                    ["zh"] = zh,
                    ["en"] = en.Length > 0 ? en : zh,
                };
            }
        }

        var personalPeaks = new List<Dictionary<string, object>>();
        var seenPersonal = new HashSet<string>(StringComparer.Ordinal);
        if (root.TryGetValue("personalPeaks", out var rawPersonal)
            && rawPersonal is object[] personalArr)
        {
            foreach (var item in personalArr)
            {
                if (personalPeaks.Count >= MaxPersonalPeakEntries) break;
                if (item is not IDictionary<string, object> entry) continue;
                var zh = entry.TryGetValue("zh", out var rawZh) ? CleanText(rawZh as string, 60) : string.Empty;
                if (zh.Length < 2) continue;
                if (!TryCoord(entry, "lat", -90.0, 90.0, out var lat)) continue;
                if (!TryCoord(entry, "lon", -180.0, 180.0, out var lon)) continue;
                var rLat = Math.Round(lat, 4);
                var rLon = Math.Round(lon, 4);
                var dedupeKey = string.Format(CultureInfo.InvariantCulture, "{0}|{1:F3},{2:F3}", zh, rLat, rLon);
                if (!seenPersonal.Add(dedupeKey)) continue;
                personalPeaks.Add(new Dictionary<string, object>(StringComparer.Ordinal)
                {
                    ["zh"] = zh,
                    ["lat"] = rLat,
                    ["lon"] = rLon,
                });
            }
        }

        var routeFingerprints = new List<Dictionary<string, object>>();
        if (root.TryGetValue("routeFingerprints", out var rawRouteFps)
            && rawRouteFps is object[] routeFpArr)
        {
            foreach (var item in routeFpArr)
            {
                if (routeFingerprints.Count >= MaxRouteFingerprintEntries) break;
                if (item is not IDictionary<string, object> entry) continue;
                var name = entry.TryGetValue("name", out var rawName) ? CleanText(rawName as string, 60) : string.Empty;
                if (name.Length < 2) continue;
                var core = entry.TryGetValue("core", out var rawCore) ? CleanText(rawCore as string, 40) : string.Empty;
                if (core.Length < 2) core = name;
                if (!entry.TryGetValue("pts", out var rawPtsObj) || rawPtsObj is not object[] rawPts
                    || rawPts.Length < 16 || rawPts.Length > 300 || (rawPts.Length & 1) != 0)
                    continue;
                var pts = new double[rawPts.Length];
                var validPts = true;
                for (var i = 0; i < rawPts.Length; i += 2)
                {
                    if (!TryNumber(rawPts[i], -90.0, 90.0, out var lat) || !TryNumber(rawPts[i + 1], -180.0, 180.0, out var lon))
                    {
                        validPts = false;
                        break;
                    }
                    pts[i] = Math.Round(lat, 4);
                    pts[i + 1] = Math.Round(lon, 4);
                }
                if (!validPts) continue;
                if (!TryCoord(entry, "distKm", 0.2, 5000.0, out var distKm)) continue;
                var asc = TryCoord(entry, "asc", 0.0, 100000.0, out var rawAsc) ? (int)Math.Round(rawAsc) : 0;
                object? maxEleObj = null;
                if (TryCoord(entry, "maxEle", -500.0, 9000.0, out var rawMaxEle))
                    maxEleObj = (int)Math.Round(rawMaxEle);
                var isLoop = entry.TryGetValue("loop", out var rawLoop) && rawLoop is bool b && b;
                var fpDict = new Dictionary<string, object>(StringComparer.Ordinal)
                {
                    ["name"] = name,
                    ["core"] = core,
                    ["pts"] = pts,
                    ["distKm"] = Math.Round(distKm, 1),
                    ["asc"] = asc,
                    ["loop"] = isLoop,
                };
                if (maxEleObj != null)
                    fpDict["maxEle"] = maxEleObj;
                routeFingerprints.Add(fpDict);
            }
        }

        var cloudSent = new Dictionary<string, string>(StringComparer.Ordinal);
        if (root.TryGetValue("cloudSent", out var rawCloudSent)
            && rawCloudSent is IDictionary<string, object> cloudSentDict)
        {
            foreach (var kv in cloudSentDict)
            {
                if (cloudSent.Count >= MaxCloudSentEntries) break;
                var k = CleanText(kv.Key, MaxKeyLength);
                var v = CleanText(kv.Value as string, MaxNameLength);
                if (k.Length > 0 && v.Length > 0)
                    cloudSent[k] = v;
            }
        }

        var output = new Dictionary<string, object>(StringComparer.Ordinal)
        {
            ["v"] = 1,
            ["customNames"] = customNames,
            ["peakCache"] = peakCache,
            ["personalPeaks"] = personalPeaks,
            ["routeFingerprints"] = routeFingerprints,
            ["cloudSent"] = cloudSent,
        };

        return serializer.Serialize(output)
            .Replace("\u2028", "\\u2028")
            .Replace("\u2029", "\\u2029");
    }

    private static string CleanText(string? value, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value))
            return string.Empty;
        var trimmed = value!.Trim();
        var sb = new StringBuilder(Math.Min(trimmed.Length, maxLength));
        foreach (var ch in trimmed)
        {
            if (char.IsControl(ch)) continue;
            sb.Append(ch);
            if (sb.Length >= maxLength) break;
        }
        return sb.ToString().Trim();
    }

    private static bool TryCoord(IDictionary<string, object> source, string key, double min, double max, out double value)
    {
        value = 0;
        if (!source.TryGetValue(key, out var raw) || raw == null)
            return false;
        return TryNumber(raw, min, max, out value);
    }

    private static bool TryNumber(object? raw, double min, double max, out double value)
    {
        value = 0;
        if (raw == null)
            return false;
        try
        {
            var parsed = Convert.ToDouble(raw, CultureInfo.InvariantCulture);
            if (double.IsNaN(parsed) || double.IsInfinity(parsed) || parsed < min || parsed > max)
                return false;
            value = parsed;
            return true;
        }
        catch (Exception ex) when (ex is FormatException or InvalidCastException or OverflowException)
        {
            return false;
        }
    }
}
