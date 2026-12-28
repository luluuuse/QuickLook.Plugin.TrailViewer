using QuickLook.Common.Helpers;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace QuickLook.Plugin.TrailViewer;

internal enum TileLookupKind
{
    Miss,
    Fresh,
    Expired,
}

internal sealed class TileCacheEntry
{
    internal byte[] Data { get; }
    internal string ContentType { get; }
    internal DateTime WrittenUtc { get; }

    internal TileCacheEntry(byte[] data, string contentType, DateTime writtenUtc)
    {
        Data = data;
        ContentType = contentType;
        WrittenUtc = writtenUtc;
    }
}

internal sealed class TileCacheStats
{
    internal long TotalBytes { get; }
    internal int TileCount { get; }

    internal TileCacheStats(long totalBytes, int tileCount)
    {
        TotalBytes = totalBytes;
        TileCount = tileCount;
    }
}

internal sealed class CustomHostMatcher
{
    private readonly string? _exactHost;
    private readonly string? _prefix;
    private readonly string? _suffix;
    private readonly HashSet<string>? _subdomains;

    internal string CanonicalHost { get; }

    internal string FilterPattern => _exactHost != null
        ? $"https://{_exactHost}/*"
        : $"https://{_prefix}*{_suffix}/*";

    internal CustomHostMatcher(string exactHost, string canonicalHost)
    {
        _exactHost = exactHost;
        CanonicalHost = canonicalHost;
    }

    internal CustomHostMatcher(string prefix, string suffix, string canonicalHost, string subdomains)
    {
        _prefix = prefix;
        _suffix = suffix;
        CanonicalHost = canonicalHost;
        if (!string.IsNullOrEmpty(subdomains))
        {
            _subdomains = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var ch in subdomains)
                _subdomains.Add(prefix + ch + suffix);
        }
    }

    internal bool Matches(string host)
    {
        if (_exactHost != null)
            return string.Equals(host, _exactHost, StringComparison.OrdinalIgnoreCase);

        if (_subdomains != null)
            return _subdomains.Contains(host);

        return _prefix != null
            && _suffix != null
            && host.Length > _prefix.Length + _suffix.Length
            && host.StartsWith(_prefix, StringComparison.OrdinalIgnoreCase)
            && host.EndsWith(_suffix, StringComparison.OrdinalIgnoreCase);
    }
}

/// <summary>
/// Persistent host-owned disk cache for map tiles, shared across versioned WebView2 origins.
/// Stores only verified image tiles keyed by normalized URL without personal API tokens.
/// </summary>
internal sealed class TileCache
{
    internal const int MaxTileBytes = 2 * 1024 * 1024;
    internal const long DefaultMaxMemoryBytes = 64L * 1024 * 1024;
    private const int HeaderLength = 5;
    private const int PruneWriteInterval = 160;
    private static readonly byte[] Magic = { 0x54, 0x56, 0x43, 0x31 }; // "TVC1"
    private static readonly TimeSpan TouchThreshold = TimeSpan.FromHours(1);

    private static readonly string DefaultDirectory = ResolveDefaultDirectory();

    private static string ResolveDefaultDirectory()
    {
        var legacyRoaming = Path.Combine(SettingHelper.LocalDataPath, PluginIdentity.Name, "tile-cache");
        if (SettingHelper.IsPortableVersion())
            return legacyRoaming;
        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (string.IsNullOrWhiteSpace(localAppData))
            return legacyRoaming;
        var localTarget = Path.Combine(localAppData, PluginIdentity.Name, "tile-cache");
        try
        {
            if (Directory.Exists(legacyRoaming) && !Directory.Exists(localTarget))
            {
                var parent = Path.GetDirectoryName(localTarget);
                if (!string.IsNullOrEmpty(parent))
                    Directory.CreateDirectory(parent);
                Directory.Move(legacyRoaming, localTarget);
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Best-effort migration from roaming %APPDATA% to %LOCALAPPDATA%.
        }
        return localTarget;
    }

    private static JavaScriptSerializer CreateSerializer() => new()
    {
        MaxJsonLength = 128 * 1024,
        RecursionLimit = 100,
    };

    internal static readonly TileCache Shared = new(DefaultDirectory);

    internal static readonly HttpClient RefreshHttpClient = CreateRefreshHttpClient();

    private static HttpClient CreateRefreshHttpClient()
    {
        NodeProber.EnsureModernTls();
        return new HttpClient(
            new HttpClientHandler
            {
                AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate,
                UseProxy = true,
                UseCookies = false,
                AllowAutoRedirect = false,
            })
        {
            Timeout = TimeSpan.FromSeconds(4),
        };
    }

    private readonly string _rootDirectory;
    private readonly long _maxMemoryBytes;
    private readonly object _memoryLock = new();
    private readonly Dictionary<string, LinkedListNode<MemoryCacheItem>> _memoryMap = new(StringComparer.Ordinal);
    private readonly LinkedList<MemoryCacheItem> _memoryLru = new();
    private long _memoryBytes;
    private int _writeCount;
    private long _approxBytes;
    private int _approxBytesInitialized;
    private bool _pruning;

    internal TileCache(string rootDirectory, long maxMemoryBytes = DefaultMaxMemoryBytes)
    {
        _rootDirectory = rootDirectory;
        _maxMemoryBytes = Math.Max(0, maxMemoryBytes);
    }

    internal long MemoryCacheBytes
    {
        get { lock (_memoryLock) return _memoryBytes; }
    }

    internal int MemoryCacheCount
    {
        get { lock (_memoryLock) return _memoryMap.Count; }
    }

    private void PutMemory(string normalizedKey, string path, TileCacheEntry entry)
    {
        if (_maxMemoryBytes <= 0 || entry.Data.Length > _maxMemoryBytes)
            return;

        lock (_memoryLock)
        {
            if (_memoryMap.TryGetValue(normalizedKey, out var existing))
            {
                _memoryBytes -= existing.Value.Entry.Data.Length;
                _memoryLru.Remove(existing);
                _memoryMap.Remove(normalizedKey);
            }

            var node = new LinkedListNode<MemoryCacheItem>(new MemoryCacheItem(normalizedKey, path, entry));
            _memoryLru.AddFirst(node);
            _memoryMap[normalizedKey] = node;
            _memoryBytes += entry.Data.Length;

            while (_memoryBytes > _maxMemoryBytes && _memoryLru.Last != null)
            {
                var tail = _memoryLru.Last;
                _memoryLru.RemoveLast();
                _memoryMap.Remove(tail.Value.Key);
                _memoryBytes -= tail.Value.Entry.Data.Length;
            }
        }
    }

    private void ClearMemory()
    {
        lock (_memoryLock)
        {
            _memoryMap.Clear();
            _memoryLru.Clear();
            _memoryBytes = 0;
        }
    }

    private void EvictMemoryForDeletedPaths(HashSet<string> deletedPaths)
    {
        if (deletedPaths.Count == 0)
            return;

        lock (_memoryLock)
        {
            if (_memoryLru.Count == 0)
                return;
            var node = _memoryLru.First;
            while (node != null)
            {
                var next = node.Next;
                if (deletedPaths.Contains(node.Value.Path))
                {
                    _memoryLru.Remove(node);
                    _memoryMap.Remove(node.Value.Key);
                    _memoryBytes -= node.Value.Entry.Data.Length;
                }
                node = next;
            }
        }
    }

    internal bool TryReadMemory(
        string normalizedKey,
        TileCacheOptions options,
        DateTime utcNow,
        out TileLookupKind kind,
        out TileCacheEntry? entry)
    {
        kind = TileLookupKind.Miss;
        entry = null;
        if (!options.Enabled || _maxMemoryBytes <= 0)
            return false;

        lock (_memoryLock)
        {
            if (!_memoryMap.TryGetValue(normalizedKey, out var node))
                return false;
            if (node != _memoryLru.First)
            {
                _memoryLru.Remove(node);
                _memoryLru.AddFirst(node);
            }
            entry = node.Value.Entry;
        }

        var expired = options.MaxAgeDays > 0
            && (utcNow - entry.WrittenUtc) > TimeSpan.FromDays(options.MaxAgeDays);
        kind = expired ? TileLookupKind.Expired : TileLookupKind.Fresh;
        return true;
    }

    private void EnsureApproxBytesInitialized()
    {
        if (Interlocked.CompareExchange(ref _approxBytesInitialized, 1, 0) != 0)
            return;
        _ = Task.Run(() =>
        {
            try
            {
                if (!Directory.Exists(_rootDirectory)) return;
                long total = 0;
                foreach (var info in new DirectoryInfo(_rootDirectory).EnumerateFiles("*.tile", SearchOption.AllDirectories))
                {
                    try
                    {
                        if (info.Exists) total += info.Length;
                    }
                    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
                }
                Interlocked.Exchange(ref _approxBytes, total);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        });
    }

    private static readonly string[] BuiltInTileFilterPatterns =
    {
        "https://tile.openstreetmap.org/*",
        "https://*.tile.openstreetmap.org/*",
        "https://tile.openstreetmap.de/*",
        "https://*.tile.openstreetmap.de/*",
        "https://tile.openstreetmap.fr/*",
        "https://*.tile.openstreetmap.fr/*",
        "https://tile-cyclosm.openstreetmap.fr/*",
        "https://*.tile-cyclosm.openstreetmap.fr/*",
        "https://tile.openmaps.fr/*",
        "https://tile.opentopomap.org/*",
        "https://*.tile.opentopomap.org/*",
        "https://tile.waymarkedtrails.org/*",
        "https://tiles.opensnowmap.org/*",
        "https://server.arcgisonline.com/ArcGIS/rest/services/*",
        "https://services.arcgisonline.com/ArcGIS/rest/services/*",
        "https://clarity.maptiles.arcgis.com/arcgis/rest/services/*",
        "https://tiles.maps.eox.at/wmts/*",
        "https://tianditu.gov.cn/*",
        "https://*.tianditu.gov.cn/*",
        "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/*",
    };

    internal static IReadOnlyList<string> GetWebResourceFilterPatterns(
        IReadOnlyList<CustomHostMatcher>? customMatchers)
    {
        var patterns = new List<string>(BuiltInTileFilterPatterns);
        if (customMatchers != null)
        {
            foreach (var matcher in customMatchers)
                patterns.Add(matcher.FilterPattern);
        }
        return patterns;
    }

    internal static IReadOnlyList<CustomHostMatcher> BuildCustomHostMatchers(string? customSourcesJson)
    {
        var matchers = new List<CustomHostMatcher>();
        if (string.IsNullOrWhiteSpace(customSourcesJson))
            return matchers;

        try
        {
            if (!(CreateSerializer().DeserializeObject(customSourcesJson) is object[] items))
                return matchers;

            foreach (var item in items)
            {
                if (!(item is IDictionary<string, object> source))
                    continue;
                var subdomains = source.TryGetValue("subdomains", out var subValue) && subValue != null
                    ? Convert.ToString(subValue) ?? string.Empty
                    : string.Empty;

                foreach (var urlField in new[] { "url", "overlayUrl" })
                {
                    if (!source.TryGetValue(urlField, out var urlValue) || urlValue == null)
                        continue;
                    var rawUrl = Convert.ToString(urlValue) ?? string.Empty;
                    if (!rawUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                        continue;

                    var candidate = rawUrl
                        .Replace("{z}", "1")
                        .Replace("{x}", "1")
                        .Replace("{y}", "1");

                    var hasSubToken = candidate.IndexOf("{s}", StringComparison.OrdinalIgnoreCase) >= 0;
                    var normalizedUrl = hasSubToken
                        ? candidate.Replace("{s}", "0").Replace("{S}", "0")
                        : candidate.Replace("%7Bs%7D", "0").Replace("%7BS%7D", "0");

                    if (!Uri.TryCreate(normalizedUrl, UriKind.Absolute, out var parsed)
                        || string.IsNullOrEmpty(parsed.Host))
                        continue;

                    var rawAuthorityEnd = rawUrl.IndexOfAny(new[] { '/', '?', '#' }, "https://".Length);
                    var rawAuthority = (rawAuthorityEnd > 0
                        ? rawUrl.Substring("https://".Length, rawAuthorityEnd - "https://".Length)
                        : rawUrl.Substring("https://".Length)).ToLowerInvariant();
                    if (rawAuthority.IndexOf('@') >= 0)
                        continue;

                    var tokenIndex = rawAuthority.IndexOf("{s}", StringComparison.OrdinalIgnoreCase);
                    if (tokenIndex >= 0)
                    {
                        var prefix = rawAuthority.Substring(0, tokenIndex);
                        var suffix = rawAuthority.Substring(tokenIndex + 3);
                        var colon = suffix.IndexOf(':');
                        if (colon >= 0)
                            suffix = suffix.Substring(0, colon);
                        var canonical = NormalizeCustomHost(prefix + suffix);
                        var trimmedCanonical = canonical.TrimStart('.');
                        if (string.IsNullOrEmpty(trimmedCanonical) || trimmedCanonical.IndexOf('.') < 0)
                            continue;
                        matchers.Add(new CustomHostMatcher(prefix, suffix, canonical, subdomains));
                    }
                    else
                    {
                        var host = parsed.Host.ToLowerInvariant();
                        matchers.Add(new CustomHostMatcher(host, NormalizeCustomHost(host)));
                    }
                }
            }
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
        {
            return Array.Empty<CustomHostMatcher>();
        }

        return matchers;
    }

    internal static bool TryBuildKey(
        Uri uri,
        IReadOnlyList<CustomHostMatcher>? customMatchers,
        out string normalizedKey)
    {
        normalizedKey = string.Empty;
        if (!uri.IsAbsoluteUri || !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
            return false;

        var host = uri.Host.ToLowerInvariant();
        if (string.IsNullOrEmpty(host)
            || host.EndsWith("." + PluginIdentity.VirtualHostSuffix, StringComparison.OrdinalIgnoreCase)
            || string.Equals(host, PluginIdentity.VirtualHostSuffix, StringComparison.OrdinalIgnoreCase))
            return false;

        var isTianditu = false;
        string? canonicalHost = null;

        if (MatchesSuffixHost(host, "tile.openstreetmap.org"))
            canonicalHost = "tile.openstreetmap.org";
        else if (MatchesSuffixHost(host, "tile.openstreetmap.de"))
            canonicalHost = "tile.openstreetmap.de";
        else if (MatchesSuffixHost(host, "tile.openstreetmap.fr"))
            canonicalHost = "tile.openstreetmap.fr";
        else if (MatchesSuffixHost(host, "tile-cyclosm.openstreetmap.fr"))
            canonicalHost = "tile-cyclosm.openstreetmap.fr";
        else if (string.Equals(host, "tile.openmaps.fr", StringComparison.OrdinalIgnoreCase))
            canonicalHost = "tile.openmaps.fr";
        else if (MatchesSuffixHost(host, "tile.opentopomap.org"))
            canonicalHost = "tile.opentopomap.org";
        else if (string.Equals(host, "tile.waymarkedtrails.org", StringComparison.OrdinalIgnoreCase))
            canonicalHost = "tile.waymarkedtrails.org";
        else if (string.Equals(host, "tiles.opensnowmap.org", StringComparison.OrdinalIgnoreCase))
            canonicalHost = "tiles.opensnowmap.org";
        else if ((string.Equals(host, "server.arcgisonline.com", StringComparison.OrdinalIgnoreCase)
                || string.Equals(host, "services.arcgisonline.com", StringComparison.OrdinalIgnoreCase))
            && (uri.AbsolutePath.StartsWith(
                    "/ArcGIS/rest/services/World_Imagery/MapServer/tile/",
                    StringComparison.OrdinalIgnoreCase)
                || uri.AbsolutePath.StartsWith(
                    "/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/",
                    StringComparison.OrdinalIgnoreCase)
                || uri.AbsolutePath.StartsWith(
                    "/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/",
                    StringComparison.OrdinalIgnoreCase)
                || uri.AbsolutePath.StartsWith(
                    "/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/",
                    StringComparison.OrdinalIgnoreCase)))
            canonicalHost = "server.arcgisonline.com";
        else if (string.Equals(host, "clarity.maptiles.arcgis.com", StringComparison.OrdinalIgnoreCase)
            && uri.AbsolutePath.StartsWith(
                "/arcgis/rest/services/World_Imagery/MapServer/tile/",
                StringComparison.OrdinalIgnoreCase))
            canonicalHost = "clarity.maptiles.arcgis.com";
        else if (string.Equals(host, "tiles.maps.eox.at", StringComparison.OrdinalIgnoreCase)
            && uri.AbsolutePath.StartsWith(
                "/wmts/",
                StringComparison.OrdinalIgnoreCase))
            canonicalHost = "tiles.maps.eox.at";
        else if (MatchesSuffixHost(host, "tianditu.gov.cn"))
        {
            canonicalHost = "t.tianditu.gov.cn";
            isTianditu = true;
        }
        else if (string.Equals(host, "s3.amazonaws.com", StringComparison.OrdinalIgnoreCase)
            && uri.AbsolutePath.StartsWith(
                "/elevation-tiles-prod/terrarium/",
                StringComparison.OrdinalIgnoreCase))
        {
            canonicalHost = "s3.amazonaws.com";
        }
        else if (customMatchers != null)
        {
            foreach (var matcher in customMatchers)
            {
                if (matcher.Matches(host))
                {
                    canonicalHost = matcher.CanonicalHost;
                    break;
                }
            }
        }

        if (canonicalHost == null)
            return false;

        var canonicalQuery = NormalizeQuery(uri.Query, stripToken: isTianditu);
        var hostPart = uri.IsDefaultPort
            ? canonicalHost
            : canonicalHost + ":" + uri.Port.ToString(System.Globalization.CultureInfo.InvariantCulture);
        normalizedKey = canonicalQuery.Length > 0
            ? hostPart + uri.AbsolutePath + "?" + canonicalQuery
            : hostPart + uri.AbsolutePath;
        return true;
    }

    internal static bool TryDetectImageContentType(
        byte[]? data,
        string? headerContentType,
        out byte code,
        out string contentType)
    {
        code = 0;
        contentType = string.Empty;
        if (data == null || data.Length == 0 || data.Length > MaxTileBytes)
            return false;

        if (data.Length >= 8
            && data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47
            && data[4] == 0x0D && data[5] == 0x0A && data[6] == 0x1A && data[7] == 0x0A)
        {
            code = 1;
            contentType = "image/png";
            return true;
        }
        if (data.Length >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF)
        {
            code = 2;
            contentType = "image/jpeg";
            return true;
        }
        if (data.Length >= 12
            && data[0] == 0x52 && data[1] == 0x49 && data[2] == 0x46 && data[3] == 0x46
            && data[8] == 0x57 && data[9] == 0x45 && data[10] == 0x42 && data[11] == 0x50)
        {
            code = 3;
            contentType = "image/webp";
            return true;
        }
        if (data.Length >= 6
            && data[0] == 0x47 && data[1] == 0x49 && data[2] == 0x46 && data[3] == 0x38
            && (data[4] == 0x37 || data[4] == 0x39) && data[5] == 0x61)
        {
            code = 4;
            contentType = "image/gif";
            return true;
        }
        if (data.Length >= 12
            && data[4] == 0x66 && data[5] == 0x74 && data[6] == 0x79 && data[7] == 0x70
            && data[8] == 0x61 && data[9] == 0x76 && data[10] == 0x69
            && (data[11] == 0x66 || data[11] == 0x73))
        {
            code = 5;
            contentType = "image/avif";
            return true;
        }
        return false;
    }

    internal TileLookupKind TryRead(
        string normalizedKey,
        TileCacheOptions options,
        DateTime utcNow,
        out TileCacheEntry? entry)
    {
        entry = null;
        if (!options.Enabled)
            return TileLookupKind.Miss;

        if (TryReadMemory(normalizedKey, options, utcNow, out var memKind, out var memEntry))
        {
            entry = memEntry;
            return memKind;
        }

        var path = PathForKey(normalizedKey);
        byte[] payload;
        string? contentType;
        DateTime writtenUtc;
        DateTime accessUtc;
        try
        {
            var info = new FileInfo(path);
            if (!info.Exists)
                return TileLookupKind.Miss;

            var fileLen = info.Length;
            if (fileLen <= HeaderLength || fileLen > MaxTileBytes + HeaderLength)
                return TileLookupKind.Miss;

            writtenUtc = info.LastWriteTimeUtc;
            accessUtc = info.LastAccessTimeUtc;

            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 4096, FileOptions.SequentialScan);
            var streamLen = fs.Length;
            if (streamLen <= HeaderLength || streamLen > MaxTileBytes + HeaderLength)
                return TileLookupKind.Miss;

            var header = new byte[HeaderLength];
            var headerRead = fs.Read(header, 0, HeaderLength);
            if (headerRead != HeaderLength
                || header[0] != Magic[0] || header[1] != Magic[1] || header[2] != Magic[2] || header[3] != Magic[3])
                return TileLookupKind.Miss;

            contentType = ContentTypeForCode(header[4]);
            if (contentType == null)
                return TileLookupKind.Miss;

            var payloadLen = (int)(streamLen - HeaderLength);
            payload = new byte[payloadLen];
            var offset = 0;
            while (offset < payloadLen)
            {
                var read = fs.Read(payload, offset, payloadLen - offset);
                if (read <= 0)
                    return TileLookupKind.Miss;
                offset += read;
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return TileLookupKind.Miss;
        }

        entry = new TileCacheEntry(payload, contentType, writtenUtc);
        PutMemory(normalizedKey, path, entry);

        var expired = options.MaxAgeDays > 0
            && (utcNow - writtenUtc) > TimeSpan.FromDays(options.MaxAgeDays);
        if (expired)
            return TileLookupKind.Expired;

        if ((utcNow - accessUtc) > TouchThreshold)
        {
            try
            {
                File.SetLastAccessTimeUtc(path, utcNow);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // Touching access time is best-effort LRU hygiene.
            }
        }
        return TileLookupKind.Fresh;
    }

    internal bool Store(
        string normalizedKey,
        byte[] imageBytes,
        string? headerContentType,
        TileCacheOptions options,
        DateTime utcNow)
    {
        if (!options.Enabled)
            return false;
        if (!TryDetectImageContentType(imageBytes, headerContentType, out var code, out var detectedContentType))
            return false;

        var path = PathForKey(normalizedKey);
        var envelope = new byte[HeaderLength + imageBytes.Length];
        Buffer.BlockCopy(Magic, 0, envelope, 0, Magic.Length);
        envelope[4] = code;
        Buffer.BlockCopy(imageBytes, 0, envelope, HeaderLength, imageBytes.Length);

        try
        {
            var folder = Path.GetDirectoryName(path);
            if (string.IsNullOrEmpty(folder))
                return false;
            Directory.CreateDirectory(folder);
            AtomicFile.WriteBytes(path, envelope);
            File.SetLastWriteTimeUtc(path, utcNow);
            File.SetLastAccessTimeUtc(path, utcNow);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }

        var memCopy = new byte[imageBytes.Length];
        Buffer.BlockCopy(imageBytes, 0, memCopy, 0, imageBytes.Length);
        PutMemory(normalizedKey, path, new TileCacheEntry(memCopy, detectedContentType, utcNow));

        EnsureApproxBytesInitialized();
        var approxNow = Interlocked.Add(ref _approxBytes, envelope.Length);
        var writes = Interlocked.Increment(ref _writeCount);
        var budgetThreshold = options.MaxBytes > 0 ? (long)(options.MaxBytes * 1.05) : 0L;
        var overBudget = !options.IsUnlimited && approxNow > budgetThreshold;
        var dynamicInterval = approxNow >= 100L * 1024 * 1024 ? 400 : PruneWriteInterval;
        if ((!options.IsUnlimited || options.MaxAgeDays > 0)
            && (overBudget || writes % dynamicInterval == 0))
            SchedulePrune(options, removeExpired: IsNetworkAvailable());

        return true;
    }

    private readonly object _pruneLock = new();
    private TileCacheOptions? _pendingPruneOptions;
    private bool _pendingPruneRemoveExpired;
    private List<Action<TileCacheStats>>? _pendingPruneCallbacks;

    internal void SchedulePrune(
        TileCacheOptions options,
        bool removeExpired,
        Action<TileCacheStats>? onComplete = null)
    {
        List<Action<TileCacheStats>>? initialCallbacks;
        lock (_pruneLock)
        {
            if (_pruning)
            {
                _pendingPruneOptions = options;
                _pendingPruneRemoveExpired = _pendingPruneRemoveExpired || removeExpired;
                if (onComplete != null)
                {
                    _pendingPruneCallbacks ??= new List<Action<TileCacheStats>>();
                    _pendingPruneCallbacks.Add(onComplete);
                }
                return;
            }
            _pruning = true;
            initialCallbacks = onComplete != null
                ? new List<Action<TileCacheStats>> { onComplete }
                : null;
        }

        RunPruneLoop(options, removeExpired, initialCallbacks);
    }

    private void RunPruneLoop(
        TileCacheOptions options,
        bool removeExpired,
        List<Action<TileCacheStats>>? callbacks)
    {
        _ = Task.Run(() =>
        {
            var currentOptions = options;
            var currentRemoveExpired = removeExpired;
            var currentCallbacks = callbacks;
            try
            {
                while (true)
                {
                    var stats = Prune(currentOptions, DateTime.UtcNow, currentRemoveExpired);
                    if (currentCallbacks != null)
                    {
                        foreach (var cb in currentCallbacks)
                        {
                            try { cb(stats); }
                            catch (Exception ex) { System.Diagnostics.Debug.WriteLine($"[TrailViewer] tile cache callback failed: {ex.Message}"); }
                        }
                    }

                    lock (_pruneLock)
                    {
                        if (_pendingPruneOptions == null)
                        {
                            _pruning = false;
                            return;
                        }
                        currentOptions = _pendingPruneOptions;
                        currentRemoveExpired = _pendingPruneRemoveExpired;
                        currentCallbacks = _pendingPruneCallbacks;
                        _pendingPruneOptions = null;
                        _pendingPruneRemoveExpired = false;
                        _pendingPruneCallbacks = null;
                    }
                }
            }
            catch (Exception ex)
            {
                System.Diagnostics.Debug.WriteLine($"[TrailViewer] tile cache prune loop failed: {ex.Message}");
                List<Action<TileCacheStats>>? dropped = null;
                lock (_pruneLock)
                {
                    dropped = _pendingPruneCallbacks;
                    _pendingPruneOptions = null;
                    _pendingPruneRemoveExpired = false;
                    _pendingPruneCallbacks = null;
                    _pruning = false;
                }
                if (dropped != null)
                {
                    foreach (var cb in dropped)
                    {
                        try { cb(new TileCacheStats(0, 0)); }
                        catch { }
                    }
                }
            }
        });
    }

    internal TileCacheStats Prune(TileCacheOptions options, DateTime utcNow, bool removeExpired)
    {
        if (!Directory.Exists(_rootDirectory))
            return new TileCacheStats(0, 0);

        var files = new List<TileFileRecord>();
        try
        {
            foreach (var info in new DirectoryInfo(_rootDirectory).EnumerateFiles("*.tile", SearchOption.AllDirectories))
            {
                try
                {
                    if (!info.Exists)
                        continue;
                    files.Add(new TileFileRecord(
                        info.FullName, info.Length, info.LastWriteTimeUtc, info.LastAccessTimeUtc));
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    // Skip files moving concurrently.
                }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return new TileCacheStats(0, 0);
        }

        var remaining = new List<TileFileRecord>(files.Count);
        var deletedPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var maxAge = options.MaxAgeDays > 0 ? TimeSpan.FromDays(options.MaxAgeDays) : (TimeSpan?)null;
        long totalBytes = 0;

        foreach (var file in files)
        {
            if (removeExpired && maxAge.HasValue && (utcNow - file.WrittenUtc) > maxAge.Value)
            {
                if (TryDeleteFile(file.Path))
                    deletedPaths.Add(file.Path);
                continue;
            }
            remaining.Add(file);
            totalBytes += file.Length;
        }

        if (!options.IsUnlimited && totalBytes > options.MaxBytes && remaining.Count > 0)
        {
            var targetBytes = options.MaxBytes > 0 ? (long)(options.MaxBytes * 0.90) : 0L;
            remaining = EvictOldestToTarget(remaining, ref totalBytes, targetBytes, deletedPaths);
        }

        EvictMemoryForDeletedPaths(deletedPaths);
        RemoveEmptyShardDirectories();
        var finalBytes = Math.Max(0, totalBytes);
        Interlocked.Exchange(ref _approxBytes, finalBytes);
        Interlocked.Exchange(ref _approxBytesInitialized, 1);
        return new TileCacheStats(finalBytes, remaining.Count);
    }

    private static List<TileFileRecord> EvictOldestToTarget(
        List<TileFileRecord> remaining, ref long totalBytes, long targetBytes, HashSet<string> deletedPaths)
    {
        // Bucket files across 64 access-time slices so eviction stays O(N) without sorting 100k+ entries;
        // only the single boundary slice crossing targetBytes needs sorting.
        const int BucketCount = 64;
        long minTick = long.MaxValue;
        long maxTick = long.MinValue;
        foreach (var file in remaining)
        {
            var t = file.AccessUtc.Ticks;
            if (t < minTick) minTick = t;
            if (t > maxTick) maxTick = t;
        }

        if (maxTick <= minTick || remaining.Count <= 256)
        {
            remaining.Sort((a, b) =>
            {
                var access = a.AccessUtc.CompareTo(b.AccessUtc);
                return access != 0 ? access : a.WrittenUtc.CompareTo(b.WrittenUtc);
            });
            var keptDirect = new List<TileFileRecord>(remaining.Count);
            foreach (var file in remaining)
            {
                if (totalBytes > targetBytes && TryDeleteFile(file.Path))
                {
                    totalBytes -= file.Length;
                    deletedPaths.Add(file.Path);
                }
                else
                {
                    keptDirect.Add(file);
                }
            }
            return keptDirect;
        }

        var span = (double)(maxTick - minTick);
        var buckets = new List<TileFileRecord>[BucketCount];
        var bucketBytes = new long[BucketCount];
        foreach (var file in remaining)
        {
            var idx = (int)(((file.AccessUtc.Ticks - minTick) / span) * (BucketCount - 1));
            if (idx < 0) idx = 0;
            else if (idx >= BucketCount) idx = BucketCount - 1;
            buckets[idx] ??= new List<TileFileRecord>();
            buckets[idx].Add(file);
            bucketBytes[idx] += file.Length;
        }

        var kept = new List<TileFileRecord>(remaining.Count);
        for (var b = 0; b < BucketCount; b++)
        {
            var slice = buckets[b];
            if (slice == null || slice.Count == 0) continue;
            if (totalBytes <= targetBytes)
            {
                kept.AddRange(slice);
                continue;
            }
            if (totalBytes - bucketBytes[b] > targetBytes)
            {
                foreach (var file in slice)
                {
                    if (TryDeleteFile(file.Path))
                    {
                        totalBytes -= file.Length;
                        deletedPaths.Add(file.Path);
                    }
                    else
                    {
                        kept.Add(file);
                    }
                }
                continue;
            }
            slice.Sort((a, c) =>
            {
                var access = a.AccessUtc.CompareTo(c.AccessUtc);
                return access != 0 ? access : a.WrittenUtc.CompareTo(c.WrittenUtc);
            });
            foreach (var file in slice)
            {
                if (totalBytes > targetBytes && TryDeleteFile(file.Path))
                {
                    totalBytes -= file.Length;
                    deletedPaths.Add(file.Path);
                }
                else
                {
                    kept.Add(file);
                }
            }
        }
        return kept;
    }

    internal TileCacheStats GetStats()
    {
        if (!Directory.Exists(_rootDirectory))
            return new TileCacheStats(0, 0);

        long totalBytes = 0;
        var count = 0;
        try
        {
            foreach (var info in new DirectoryInfo(_rootDirectory).EnumerateFiles("*.tile", SearchOption.AllDirectories))
            {
                try
                {
                    if (!info.Exists)
                        continue;
                    totalBytes += info.Length;
                    count++;
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    // Skip files moving concurrently.
                }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return new TileCacheStats(0, 0);
        }
        Interlocked.Exchange(ref _approxBytes, totalBytes);
        return new TileCacheStats(totalBytes, count);
    }

    internal TileCacheStats Clear()
    {
        ClearMemory();
        if (!Directory.Exists(_rootDirectory))
            return new TileCacheStats(0, 0);

        try
        {
            foreach (var file in Directory.EnumerateFiles(_rootDirectory, "*.tile", SearchOption.AllDirectories))
                TryDeleteFile(file);
            RemoveEmptyShardDirectories();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Best-effort clear; return whatever remains.
        }
        Interlocked.Exchange(ref _approxBytes, 0);
        return GetStats();
    }

    internal string PathForKey(string normalizedKey)
    {
        using var sha = new SHA256Managed();
        var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(normalizedKey));
        var builder = new StringBuilder(hash.Length * 2);
        foreach (var b in hash)
            builder.Append(b.ToString("x2"));
        var hex = builder.ToString();
        return Path.Combine(_rootDirectory, hex.Substring(0, 2), hex + ".tile");
    }

    internal static bool IsNetworkAvailable()
    {
        try
        {
            return NetworkInterface.GetIsNetworkAvailable();
        }
        catch
        {
            return true;
        }
    }

    private static bool MatchesSuffixHost(string host, string suffix) =>
        string.Equals(host, suffix, StringComparison.OrdinalIgnoreCase)
        || host.EndsWith("." + suffix, StringComparison.OrdinalIgnoreCase);

    private static string NormalizeCustomHost(string host)
    {
        if (host.EndsWith(".google.com", StringComparison.OrdinalIgnoreCase))
        {
            var dot = host.IndexOf('.');
            var prefix = dot > 0 ? host.Substring(0, dot) : host;
            if (prefix.StartsWith("mts", StringComparison.OrdinalIgnoreCase)
                && prefix.Length == 4 && char.IsDigit(prefix[3]))
                return "mts" + host.Substring(dot);
            if (prefix.StartsWith("mt", StringComparison.OrdinalIgnoreCase)
                && prefix.Length == 3 && char.IsDigit(prefix[2]))
                return "mt" + host.Substring(dot);
        }
        return host;
    }

    private static string NormalizeQuery(string query, bool stripToken)
    {
        if (string.IsNullOrEmpty(query) || query == "?")
            return string.Empty;

        var trimmed = query[0] == '?' ? query.Substring(1) : query;
        if (trimmed.Length == 0)
            return string.Empty;

        var pairs = new List<string>();
        foreach (var part in trimmed.Split('&'))
        {
            if (part.Length == 0)
                continue;
            var equals = part.IndexOf('=');
            var key = equals >= 0 ? part.Substring(0, equals) : part;
            if (stripToken && string.Equals(key, "tk", StringComparison.OrdinalIgnoreCase))
                continue;
            pairs.Add(part);
        }
        if (pairs.Count == 0)
            return string.Empty;
        pairs.Sort(StringComparer.Ordinal);
        return string.Join("&", pairs);
    }

    private static string? ContentTypeForCode(byte code) => code switch
    {
        1 => "image/png",
        2 => "image/jpeg",
        3 => "image/webp",
        4 => "image/gif",
        5 => "image/avif",
        _ => null,
    };

    private static bool TryDeleteFile(string path)
    {
        try
        {
            if (File.Exists(path))
                File.Delete(path);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    private void RemoveEmptyShardDirectories()
    {
        try
        {
            foreach (var dir in Directory.EnumerateDirectories(_rootDirectory))
            {
                try
                {
                    if (!Directory.EnumerateFileSystemEntries(dir).Any())
                        Directory.Delete(dir);
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    // Ignore busy shard directories.
                }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Ignore top-level enumeration errors.
        }
    }

    private sealed class MemoryCacheItem
    {
        internal string Key { get; }
        internal string Path { get; }
        internal TileCacheEntry Entry { get; }

        internal MemoryCacheItem(string key, string path, TileCacheEntry entry)
        {
            Key = key;
            Path = path;
            Entry = entry;
        }
    }

    private sealed class TileFileRecord
    {
        internal string Path { get; }
        internal long Length { get; }
        internal DateTime WrittenUtc { get; }
        internal DateTime AccessUtc { get; }

        internal TileFileRecord(string path, long length, DateTime writtenUtc, DateTime accessUtc)
        {
            Path = path;
            Length = length;
            WrittenUtc = writtenUtc;
            AccessUtc = accessUtc;
        }
    }
}
