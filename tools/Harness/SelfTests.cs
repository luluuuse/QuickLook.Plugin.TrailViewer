using QuickLook.Plugin.TrailViewer;
using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

internal static class SelfTests
{
    private static int _failures;

    public static int Run()
    {
        _failures = 0;
        var root = FindRepositoryRoot();
        var temporary = Path.Combine(Path.GetTempPath(), "TrailViewer-host-tests-" + Guid.NewGuid().ToString("n"));
        Directory.CreateDirectory(temporary);
        try
        {
            TestKmzDetection(root);
            TestKmzExtraction(root, temporary);
            TestKmzResources(root, temporary);
            TestKmzResourceLimits(temporary);
            TestKmzTraversal(temporary);
            TestKmzLimit(root, temporary);
            TestSourceSafety(temporary);
            TestViewerShutdownFilter();
            TestClipboardRetry();
            TestPreferences(temporary);
            TestCustomSources(temporary);
            TestTileCache(temporary);
            TestProductIdentity(temporary);
            TestCustomSourceEncryption(temporary);
            TestViewerBuildId(temporary);
            TestOverlayTransfer();
            TestTrackSaveService(temporary);
            TestKmzBuild(root, temporary);
            TestAtomicFile(temporary);
            TestViewerMessages();
            TestAttachmentExport(temporary);
            TestUpdateChecker(temporary);
            TestPanelStateMachines();
            TestRecapPeakStore(temporary);
            TestDnsValidationAndBuildId();
            TestHostBoundaryRobustness(temporary);
            TestGlobalKeysStateMachine();
        }
        finally
        {
            try { Directory.Delete(temporary, true); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }

        Console.WriteLine(_failures == 0 ? "\nhost checks OK" : $"\n{_failures} host checks failed");
        return _failures == 0 ? 0 : 1;
    }

    private static void TestKmzDetection(string root)
    {
        var fixtures = Path.Combine(root, "tests", "fixtures");
        var names = new[]
        {
            "kmz-doc.kmz",
            "kmz-named.kmz",
            "kmz-nested.kmz",
            "kmz-empty.kmz",
            "kmz-no-kml.kmz",
            "kmz-corrupt.kmz",
        };
        var expected = new[] { true, true, true, false, false, false };
        for (var i = 0; i < names.Length; i++)
        {
            var file = Path.Combine(fixtures, names[i]);
            Check($"KMZ document detection: {names[i]}", KmzArchive.HasDocument(file) == expected[i]);
        }
    }

    private static void TestKmzExtraction(string root, string temporary)
    {
        var fixtures = Path.Combine(root, "tests", "fixtures");
        foreach (var name in new[] { "kmz-doc.kmz", "kmz-named.kmz", "kmz-nested.kmz" })
        {
            var folder = Path.Combine(temporary, "extract-" + Guid.NewGuid().ToString("n"));
            Directory.CreateDirectory(folder);
            var extracted = KmzArchive.ExtractDocument(Path.Combine(fixtures, name), folder);
            var parent = name == "kmz-nested.kmz" ? "files" : "";
            var wanted = Path.Combine(folder, parent, Path.GetFileNameWithoutExtension(name) + ".kml");
            Check($"{name} keeps its archive name", extracted == wanted, extracted);
            Check($"{name} contains a KML root", File.ReadAllText(extracted).Contains("<kml"), extracted);
            Check($"{name} leaves no partial file",
                Directory.GetFiles(folder, "*", SearchOption.AllDirectories).Length == 1);
        }

        ExpectInvalidData("an archive without KML is rejected", () =>
            KmzArchive.ExtractDocument(Path.Combine(fixtures, "kmz-no-kml.kmz"), temporary));
    }

    private static void TestKmzResources(string root, string temporary)
    {
        var photo = File.ReadAllBytes(Path.Combine(root, "tests", "fixtures", "photo.png"));

        var flatArchive = Path.Combine(temporary, "photo-resources.kmz");
        using (var archive = ZipFile.Open(flatArchive, ZipArchiveMode.Create))
        {
            WriteEntry(archive, "doc.kml",
                "<kml xmlns=\"http://www.opengis.net/kml/2.2\"><Document><Placemark><description><![CDATA["
                + "<img src=\"files/photo%20one.png?cache=1&amp;size=large\" />"
                + "<a href=\"icons/icon.png\">icon</a>]]></description><Point><coordinates>0,0</coordinates>"
                + "</Point></Placemark></Document></kml>");
            WriteEntry(archive, "files/photo one.png", photo);
            WriteEntry(archive, "icons/icon.png", photo);
            WriteEntry(archive, "not-referenced.png", photo);
        }

        var flatFolder = Path.Combine(temporary, "photo-resources");
        Directory.CreateDirectory(flatFolder);
        var flatDocument = KmzArchive.ExtractDocument(flatArchive, flatFolder);
        Check("KMZ keeps the document at its original relative directory",
            flatDocument == Path.Combine(flatFolder, "photo-resources.kml"), flatDocument);
        Check("KMZ extracts an encoded image path beside the document",
            File.Exists(Path.Combine(flatFolder, "files", "photo one.png")));
        Check("KMZ extracts references from href attributes",
            File.Exists(Path.Combine(flatFolder, "icons", "icon.png")));
        Check("KMZ leaves unreferenced resources out of the preview folder",
            !File.Exists(Path.Combine(flatFolder, "not-referenced.png")));
        Check("KMZ copies image bytes without changing them",
            File.ReadAllBytes(Path.Combine(flatFolder, "files", "photo one.png")).SequenceEqual(photo));

        var nestedArchive = Path.Combine(temporary, "nested-resources.kmz");
        using (var archive = ZipFile.Open(nestedArchive, ZipArchiveMode.Create))
        {
            WriteEntry(archive, "album/doc.kml",
                "<kml xmlns=\"http://www.opengis.net/kml/2.2\"><Document><Placemark><description><![CDATA["
                + "<img src=\"media/local.png\" />"
                + "<img src=\"../shared/photo.png\" />"
                + "<img src=\"../../escape.png\" />"
                + "]]></description><Point><coordinates>0,0</coordinates></Point></Placemark></Document></kml>");
            WriteEntry(archive, "album/media/local.png", photo);
            WriteEntry(archive, "shared/photo.png", photo);
            WriteEntry(archive, "escape.png", photo);
        }

        var nestedFolder = Path.Combine(temporary, "nested-resources");
        Directory.CreateDirectory(nestedFolder);
        var nestedDocument = KmzArchive.ExtractDocument(nestedArchive, nestedFolder);
        Check("nested KMZ document keeps its parent directory",
            nestedDocument == Path.Combine(nestedFolder, "album", "nested-resources.kml"), nestedDocument);
        Check("nested KMZ extracts an image beside the document",
            File.Exists(Path.Combine(nestedFolder, "album", "media", "local.png")));
        Check("nested KMZ resolves a parent-relative image inside the archive root",
            File.Exists(Path.Combine(nestedFolder, "shared", "photo.png")));
        Check("nested KMZ rejects a reference above the archive root",
            !File.Exists(Path.Combine(nestedFolder, "escape.png")));

        var viewerUrl = new Uri(TrailViewerPanel.BuildViewerUrl(nestedDocument, "nested-resources.kmz", nestedFolder));
        var source = viewerUrl.Query.TrimStart('?').Split('&')
            .First((part) => part.StartsWith("src=", StringComparison.Ordinal))
            .Substring(4);
        var sourceUrl = Uri.UnescapeDataString(source);
        Check("KMZ viewer URL includes the preserved document directory",
            sourceUrl.IndexOf("/album/nested-resources.kml?", StringComparison.OrdinalIgnoreCase) >= 0, sourceUrl);
    }

    private static void TestKmzResourceLimits(string temporary)
    {
        var oversized = Path.Combine(temporary, "oversized-resource.kmz");
        using (var archive = ZipFile.Open(oversized, ZipArchiveMode.Create))
        {
            WriteEntry(archive, "doc.kml",
                "<kml><Document><Placemark><description><![CDATA[<img src=\"files/large.jpg\" />"
                + "]]></description></Placemark></Document></kml>");
            var entry = archive.CreateEntry("files/large.jpg", CompressionLevel.Optimal);
            using var stream = entry.Open();
            var buffer = new byte[81920];
            long remaining = 30L * 1024 * 1024 + 1;
            while (remaining > 0)
            {
                var count = (int)Math.Min(buffer.Length, remaining);
                stream.Write(buffer, 0, count);
                remaining -= count;
            }
        }

        var oversizedFolder = Path.Combine(temporary, "oversized-resource");
        Directory.CreateDirectory(oversizedFolder);
        ExpectInvalidData("a KMZ image over 30 MB is rejected", () =>
            KmzArchive.ExtractDocument(oversized, oversizedFolder));
        Check("an oversized KMZ image leaves no partial files",
            Directory.GetFiles(oversizedFolder, "*", SearchOption.AllDirectories).Length == 0);

        var tooMany = Path.Combine(temporary, "too-many-resources.kmz");
        var description = new StringBuilder();
        using (var archive = ZipFile.Open(tooMany, ZipArchiveMode.Create))
        {
            for (var i = 0; i < 1001; i++)
            {
                var name = $"files/image-{i}.png";
                description.Append($"<img src=\"{name}\" />");
                WriteEntry(archive, name, new byte[] { 0 });
            }
            WriteEntry(archive, "doc.kml",
                "<kml><Document><Placemark><description><![CDATA["
                + description
                + "]]></description></Placemark></Document></kml>");
        }

        var tooManyFolder = Path.Combine(temporary, "too-many-resources");
        Directory.CreateDirectory(tooManyFolder);
        ExpectInvalidData("a KMZ over the 1000-image limit is rejected", () =>
            KmzArchive.ExtractDocument(tooMany, tooManyFolder));
        Check("a resource-limit failure removes the KML and copied images",
            Directory.GetFiles(tooManyFolder, "*", SearchOption.AllDirectories).Length == 0);
    }

    private static void TestKmzTraversal(string temporary)
    {
        var archivePath = Path.Combine(temporary, "safe.kmz");
        using (var archive = ZipFile.Open(archivePath, ZipArchiveMode.Create))
        {
            var entry = archive.CreateEntry("../escape.kml");
            using var writer = new StreamWriter(entry.Open(), new UTF8Encoding(false));
            writer.Write("<kml xmlns=\"http://www.opengis.net/kml/2.2\"/>");
        }

        var folder = Path.Combine(temporary, "traversal");
        Directory.CreateDirectory(folder);
        var extracted = KmzArchive.ExtractDocument(archivePath, folder);
        Check("entry names never escape the extraction folder",
            Path.GetFullPath(extracted).StartsWith(Path.GetFullPath(folder) + Path.DirectorySeparatorChar,
                StringComparison.OrdinalIgnoreCase), extracted);
        Check("a traversal entry is written as the archive filename",
            Path.GetFileName(extracted) == "safe.kml", extracted);
        Check("no file is written one level above", !File.Exists(Path.Combine(temporary, "escape.kml")));
    }

    private static void TestKmzLimit(string root, string temporary)
    {
        var large = Path.Combine(temporary, "too-large.kmz");
        const long limit = 64L * 1024 * 1024;
        using (var archive = ZipFile.Open(large, ZipArchiveMode.Create))
        {
            var entry = archive.CreateEntry("doc.kml", CompressionLevel.Optimal);
            using var stream = entry.Open();
            var buffer = new byte[81920];
            long remaining = limit + 1;
            while (remaining > 0)
            {
                var count = (int)Math.Min(buffer.Length, remaining);
                stream.Write(buffer, 0, count);
                remaining -= count;
            }
        }

        var folder = Path.Combine(temporary, "too-large");
        Directory.CreateDirectory(folder);
        ExpectInvalidData("a KML over the 64 MB limit is rejected", () =>
            KmzArchive.ExtractDocument(large, folder));
        Check("the oversized KML leaves no partial file", Directory.GetFiles(folder).Length == 0);

        var noDocument = Path.Combine(root, "tests", "fixtures", "kmz-empty.kmz");
        ExpectInvalidData("an empty KMZ is rejected during extraction", () =>
            KmzArchive.ExtractDocument(noDocument, folder));
    }

    private static void TestSourceSafety(string temporary)
    {
        Check("a 64 MB direct track remains accepted",
            !TrailViewerPanel.IsOversized(TrailViewerPanel.MaxInputBytes));
        Check("a direct track over 64 MB is rejected",
            TrailViewerPanel.IsOversized(TrailViewerPanel.MaxInputBytes + 1));
        Check("a photo-heavy KMZ archive up to 1088 MB is accepted",
            !TrailViewerPanel.IsOversized(120L * 1024 * 1024, isKmz: true)
            && !TrailViewerPanel.IsOversized(TrailViewerPanel.MaxKmzInputBytes, isKmz: true));
        Check("a KMZ archive over 1088 MB is rejected",
            TrailViewerPanel.IsOversized(TrailViewerPanel.MaxKmzInputBytes + 1, isKmz: true));

        var source = Path.Combine(temporary, "source", "route.kmz");
        var target = TrailViewerPanel.OverlayTarget(source, "overlay.png");
        Check("an overlay is written beside the original archive",
            target == Path.Combine(temporary, "source", "overlay.png"), target);
    }

    private static void TestViewerShutdownFilter()
    {
        Check("viewer COM shutdown is handled",
            TrailViewerPanel.IsViewerShutdown(
                new System.Runtime.InteropServices.COMException("closed")));
        Check("a dispatcher shutdown cancellation is handled",
            TrailViewerPanel.IsViewerShutdown(new System.Threading.Tasks.TaskCanceledException()));
        Check("unrelated viewer errors are not swallowed",
            !TrailViewerPanel.IsViewerShutdown(new ArgumentException("bad input")));
    }

    private static void TestClipboardRetry()
    {
        var attempts = 0;
        TrailViewerPanel.SetClipboardTextAsync("point", _ =>
        {
            attempts++;
            if (attempts < 3)
                throw new System.Runtime.InteropServices.ExternalException("clipboard busy");
        }, 3, 0).GetAwaiter().GetResult();
        Check("a briefly locked clipboard is retried", attempts == 3, attempts.ToString());

        var finalFailure = false;
        try
        {
            TrailViewerPanel.SetClipboardTextAsync("point", _ =>
                throw new System.Runtime.InteropServices.ExternalException("clipboard busy"), 2, 0)
                .GetAwaiter().GetResult();
        }
        catch (System.Runtime.InteropServices.ExternalException)
        {
            finalFailure = true;
        }
        Check("a permanently unavailable clipboard still reports failure", finalFailure);
    }

    private static void TestPreferences(string temporary)
    {
        var path = Path.Combine(temporary, "settings", "viewer-settings.txt");
        Check("preferences start empty", ViewerPreferences.QueryFromFile(path) == "");

        ViewerPreferences.SaveFromQueryToFile(
            "layer=terrain&pins=0&lang=EN&evil=value&exportSize=1%3A1&exportSize=bad"
            + "&layer=terrain.openTopo&exportInk=white&pins=1&exportScrim=soft&broken&%ZZ=bad",
            path);
        Check("preferences accept only the final valid values",
            ViewerPreferences.QueryFromFile(path)
                == "exportInk=white&exportScrim=soft&exportSize=1%3A1&layer=terrain.openTopo&pins=1",
            ViewerPreferences.QueryFromFile(path));

        ViewerPreferences.SaveFromQueryToFile("pins=0&lang=zh&unknown=terrain", path);
        Check("a later message merges with the existing values",
            ViewerPreferences.QueryFromFile(path)
                == "exportInk=white&exportScrim=soft&exportSize=1%3A1&lang=zh&layer=terrain.openTopo&pins=0",
            ViewerPreferences.QueryFromFile(path));

        var before = ViewerPreferences.QueryFromFile(path);
        ViewerPreferences.SaveFromQueryToFile("layer=" + new string('x', 4096), path);
        Check("an oversized settings message is ignored", ViewerPreferences.QueryFromFile(path) == before);

        File.WriteAllLines(path, new[]
        {
            "junk",
            "layer=terrain",
            "layer=invalid",
            "pins=1",
            "exportSize=4:3",
            "lang=zh",
        }, new UTF8Encoding(false));
        Check("invalid lines on disk are ignored",
            ViewerPreferences.QueryFromFile(path) == "exportSize=4%3A3&lang=zh&layer=terrain&pins=1",
            ViewerPreferences.QueryFromFile(path));
        ViewerPreferences.SaveFromQueryToFile("layer=satellite.eoxS2", path);
        ViewerPreferences.SaveFromQueryToFile("exportContent=track&exportProfile=ele", path);
        Check("export content and profile preferences persist valid values",
            ViewerPreferences.QueryFromFile(path).Contains("exportContent=track")
            && ViewerPreferences.QueryFromFile(path).Contains("exportProfile=ele"),
            ViewerPreferences.QueryFromFile(path));
        ViewerPreferences.SaveFromQueryToFile("exportContent=bad&exportProfile=bad", path);
        Check("invalid export content/profile values are ignored",
            ViewerPreferences.QueryFromFile(path).Contains("exportContent=track")
            && ViewerPreferences.QueryFromFile(path).Contains("exportProfile=ele"));
        Check("built-in satellite provider IDs are valid map preferences",
            ViewerPreferences.QueryFromFile(path).Contains("layer=satellite.eoxS2"),
            ViewerPreferences.QueryFromFile(path));
        ViewerPreferences.SaveFromQueryToFile("layer=custom.mwkubd7l0", path);
        Check("custom source IDs are persisted across previews",
            ViewerPreferences.QueryFromFile(path).Contains("layer=custom.mwkubd7l0"),
            ViewerPreferences.QueryFromFile(path));
        ViewerPreferences.SaveFromQueryToFile("layer=custom.", path);
        ViewerPreferences.SaveFromQueryToFile("layer=custom.bad%20id", path);
        Check("malformed custom source IDs do not overwrite saved layer",
            ViewerPreferences.QueryFromFile(path).Contains("layer=custom.mwkubd7l0"),
            ViewerPreferences.QueryFromFile(path));
        ViewerPreferences.SaveFromQueryToFile("playbackMarker=ufo", path);
        Check("valid playbackMarker preference is persisted across previews",
            ViewerPreferences.QueryFromFile(path).Contains("playbackMarker=ufo"),
            ViewerPreferences.QueryFromFile(path));
        ViewerPreferences.SaveFromQueryToFile("playbackMarker=submarine", path);
        Check("invalid playbackMarker preference is rejected without overwriting saved value",
            ViewerPreferences.QueryFromFile(path).Contains("playbackMarker=ufo"),
            ViewerPreferences.QueryFromFile(path));
        Check("no temporary preference files are left",
            !Directory.GetFiles(Path.GetDirectoryName(path), "*.tmp").Any()
            && !Directory.GetFiles(Path.GetDirectoryName(path), "*.old").Any());

        var cachePrefsPath = Path.Combine(temporary, "settings", "tile-cache-settings.txt");
        var defaultCacheOpts = ViewerPreferences.ReadTileCacheOptions(cachePrefsPath);
        Check("tile cache options default to enabled, 512 MB and 30 days",
            defaultCacheOpts.Enabled && defaultCacheOpts.MaxMegabytes == 512 && defaultCacheOpts.MaxAgeDays == 30
            && !defaultCacheOpts.IsUnlimited);
        ViewerPreferences.SaveFromQueryToFile("tileCache=0&tileCacheMaxMb=2048&tileCacheDays=0", cachePrefsPath);
        var updatedCacheOpts = ViewerPreferences.ReadTileCacheOptions(cachePrefsPath);
        Check("tile cache options persist valid finite limit values",
            !updatedCacheOpts.Enabled && updatedCacheOpts.MaxMegabytes == 2048 && updatedCacheOpts.MaxAgeDays == 0
            && !updatedCacheOpts.IsUnlimited);
        ViewerPreferences.SaveFromQueryToFile("tileCache=1&tileCacheMaxMb=0&tileCacheDays=7", cachePrefsPath);
        var unlimitedCacheOpts = ViewerPreferences.ReadTileCacheOptions(cachePrefsPath);
        Check("tile cache options persist unlimited capacity mode",
            unlimitedCacheOpts.Enabled && unlimitedCacheOpts.MaxMegabytes == 0 && unlimitedCacheOpts.MaxAgeDays == 7
            && unlimitedCacheOpts.IsUnlimited);
        ViewerPreferences.SaveFromQueryToFile("tileCache=bad&tileCacheMaxMb=1024&tileCacheDays=12", cachePrefsPath);
        ViewerPreferences.SaveFromQueryToFile("tileCache=bad&tileCacheMaxMb=9999&tileCacheDays=12", cachePrefsPath);
        var preservedCacheOpts = ViewerPreferences.ReadTileCacheOptions(cachePrefsPath);
        Check("invalid or removed tile cache option values do not overwrite saved settings",
            preservedCacheOpts.Enabled && preservedCacheOpts.MaxMegabytes == 0 && preservedCacheOpts.MaxAgeDays == 7
            && preservedCacheOpts.IsUnlimited);

        var themePrefsPath = Path.Combine(temporary, "settings", "theme-settings.txt");
        Check("default host theme resolves to classic dark background",
            ViewerPreferences.ResolveThemeId(themePrefsPath) == "classic"
            && ViewerPreferences.ResolveHostTheme(themePrefsPath) == QuickLook.Common.Plugin.Themes.Dark
            && ViewerPreferences.ResolveBackgroundRgb(themePrefsPath) == new ViewerPreferences.ThemeRgb(0x18, 0x18, 0x18));
        ViewerPreferences.SaveFromQueryToFile("theme=swiss", themePrefsPath);
        Check("swiss theme resolves to light host theme and #eceae2 background",
            ViewerPreferences.ResolveThemeId(themePrefsPath) == "swiss"
            && ViewerPreferences.ResolveHostTheme(themePrefsPath) == QuickLook.Common.Plugin.Themes.Light
            && ViewerPreferences.ResolveBackgroundRgb(themePrefsPath) == new ViewerPreferences.ThemeRgb(0xEC, 0xEA, 0xE2));
        ViewerPreferences.SaveFromQueryToFile("theme=forest", themePrefsPath);
        Check("forest theme resolves to dark host theme and #111a16 background",
            ViewerPreferences.ResolveHostTheme(themePrefsPath) == QuickLook.Common.Plugin.Themes.Dark
            && ViewerPreferences.ResolveBackgroundRgb(themePrefsPath) == new ViewerPreferences.ThemeRgb(0x11, 0x1A, 0x16));
        ViewerPreferences.SaveFromQueryToFile("theme=ios&layer=road.osm", themePrefsPath);
        Check("ios theme on road layer resolves to light host theme and #eef2f6 background",
            ViewerPreferences.ResolveHostTheme(themePrefsPath) == QuickLook.Common.Plugin.Themes.Light
            && ViewerPreferences.ResolveBackgroundRgb(themePrefsPath) == new ViewerPreferences.ThemeRgb(0xEE, 0xF2, 0xF6));
        ViewerPreferences.SaveFromQueryToFile("theme=ios&layer=satellite.esri", themePrefsPath);
        Check("ios theme on satellite layer resolves to dark host theme and #11161e background",
            ViewerPreferences.ResolveHostTheme(themePrefsPath) == QuickLook.Common.Plugin.Themes.Dark
            && ViewerPreferences.ResolveBackgroundRgb(themePrefsPath) == new ViewerPreferences.ThemeRgb(0x11, 0x16, 0x1E));
    }

    private static void TestTileCache(string temporary)
    {
        var cacheDir = Path.Combine(temporary, "tile-cache");
        var cache = new TileCache(cacheDir);
        var customJson = "["
            + "{\"id\":\"custom.g\",\"name\":\"G\",\"url\":\"https://mts1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}\"},"
            + "{\"id\":\"custom.sub\",\"name\":\"Sub\",\"url\":\"https://{s}.tiles.example.org/{z}/{x}/{y}.png\",\"subdomains\":\"ab\"}"
            + "]";
        var matchers = TileCache.BuildCustomHostMatchers(customJson);

        Check("built-in tile subdomains normalize to one cache key",
            TileCache.TryBuildKey(new Uri("https://a.tile.openstreetmap.fr/hot/13/100/200.png"), matchers, out var osmA)
            && TileCache.TryBuildKey(new Uri("https://c.tile.openstreetmap.fr/hot/13/100/200.png"), matchers, out var osmC)
            && osmA == osmC && osmA == "tile.openstreetmap.fr/hot/13/100/200.png",
            osmA);

        Check("Tianditu keys strip personal tokens and normalize subdomains",
            TileCache.TryBuildKey(new Uri("https://t2.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&tk=secret123&TILEMATRIX=10"), matchers, out var tdtA)
            && TileCache.TryBuildKey(new Uri("https://t6.tianditu.gov.cn/img_w/wmts?TILEMATRIX=10&SERVICE=WMTS&tk=other456"), matchers, out var tdtB)
            && tdtA == tdtB && !tdtA.Contains("secret123") && !tdtA.Contains("tk="),
            tdtA);

        var hasGoogleKey = TileCache.TryBuildKey(
            new Uri("https://mts1.google.com/vt/lyrs=y&x=1&y=2&z=3"), matchers, out var googleKey);
        var hasSubKey = TileCache.TryBuildKey(
            new Uri("https://b.tiles.example.org/10/1/2.png"), matchers, out var subKey);
        Check("custom tile sources including wildcard subdomains and Google satellites are cached",
            hasGoogleKey
            && googleKey.StartsWith("mts.google.com/vt", StringComparison.Ordinal)
            && hasSubKey
            && subKey == ".tiles.example.org/10/1/2.png",
            googleKey + " | " + subKey);

        Check("non-tile images, Esri non-tile paths and virtual hosts are never cached",
            !TileCache.TryBuildKey(new Uri("https://example.com/photos/trail.jpg"), matchers, out _)
            && !TileCache.TryBuildKey(new Uri("https://server.arcgisonline.com/other/asset.png"), matchers, out _)
            && !TileCache.TryBuildKey(new Uri("https://app-1234.trailviewer.example/tile.png"), matchers, out _)
            && !TileCache.TryBuildKey(new Uri("https://file.trailviewer.example/photo.png"), matchers, out _));

        var pngBytes = new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4 };
        var jpegBytes = new byte[] { 0xFF, 0xD8, 0xFF, 0xE0, 5, 6, 7 };
        var htmlBytes = Encoding.UTF8.GetBytes("<html>error</html>");
        Check("valid image signatures pass and HTML/empty payloads are rejected",
            TileCache.TryDetectImageContentType(pngBytes, "text/plain", out _, out var pngType) && pngType == "image/png"
            && TileCache.TryDetectImageContentType(jpegBytes, null, out _, out var jpgType) && jpgType == "image/jpeg"
            && !TileCache.TryDetectImageContentType(htmlBytes, "image/png", out _, out _)
            && !TileCache.TryDetectImageContentType(Array.Empty<byte>(), "image/png", out _, out _)
            && !cache.Store(osmA, htmlBytes, "text/html", new TileCacheOptions(true, 512, 30), DateTime.UtcNow));

        var now = new DateTime(2026, 11, 20, 12, 0, 0, DateTimeKind.Utc);
        var opts30 = new TileCacheOptions(true, 512, 30);
        Check("stored fresh tile reads back with exact payload and content type",
            cache.Store(osmA, pngBytes, "image/png", opts30, now)
            && cache.TryRead(osmA, opts30, now.AddDays(5), out var freshEntry) == TileLookupKind.Fresh
            && freshEntry != null && freshEntry.ContentType == "image/png" && freshEntry.Data.SequenceEqual(pngBytes));

        Check("disabled cache returns Miss without breaking stored entries",
            cache.TryRead(osmA, new TileCacheOptions(false, 512, 30), now, out _) == TileLookupKind.Miss);

        Check("expired tile returns Expired with stale bytes, while maxAgeDays=0 stays Fresh",
            cache.TryRead(osmA, opts30, now.AddDays(31), out var staleEntry) == TileLookupKind.Expired
            && staleEntry != null && staleEntry.Data.SequenceEqual(pngBytes)
            && cache.TryRead(osmA, new TileCacheOptions(true, 512, 0), now.AddDays(365), out _) == TileLookupKind.Fresh);

        var offlinePruned = cache.Prune(opts30, now.AddDays(31), removeExpired: false);
        Check("offline prune preserves expired tiles for fallback",
            offlinePruned.TileCount == 1
            && cache.TryRead(osmA, opts30, now.AddDays(31), out _) == TileLookupKind.Expired);

        var onlinePruned = cache.Prune(opts30, now.AddDays(31), removeExpired: true);
        Check("online prune removes expired tiles",
            onlinePruned.TileCount == 0 && cache.GetStats().TileCount == 0);

        var tinyPayload = new byte[1024];
        Buffer.BlockCopy(pngBytes, 0, tinyPayload, 0, pngBytes.Length);
        var optsForever = new TileCacheOptions(true, 512, 0);
        cache.Store("tile.openstreetmap.fr/hot/1/1/1.png", tinyPayload, "image/png", optsForever, now.AddMinutes(-30));
        cache.Store("tile.openstreetmap.fr/hot/1/1/2.png", tinyPayload, "image/png", optsForever, now.AddMinutes(-20));
        cache.Store("tile.openstreetmap.fr/hot/1/1/3.png", tinyPayload, "image/png", optsForever, now.AddMinutes(-10));
        var stats3 = cache.GetStats();
        Check("stats report accurate file count and byte total",
            stats3.TileCount == 3 && stats3.TotalBytes == 3 * (5 + tinyPayload.Length));

        var unlimitedStats = cache.Prune(new TileCacheOptions(true, 0, 0), now, removeExpired: false);
        Check("unlimited storage limit (0) preserves all cached tiles during Prune",
            unlimitedStats.TileCount == 3 && unlimitedStats.TotalBytes == stats3.TotalBytes);

        // Two tiles weigh 2058 bytes; a 2500-byte override (90% target = 2250 bytes) evicts only the oldest tile.
        var lruStats = cache.Prune(new TileCacheOptions(true, 512, 0, maxBytesOverride: 2500), now, removeExpired: false);
        Check("LRU eviction removes oldest-accessed tile while keeping newer entries",
            lruStats.TileCount == 2
            && cache.TryRead("tile.openstreetmap.fr/hot/1/1/1.png", optsForever, now, out _) == TileLookupKind.Miss
            && cache.TryRead("tile.openstreetmap.fr/hot/1/1/2.png", optsForever, now, out _) == TileLookupKind.Fresh
            && cache.TryRead("tile.openstreetmap.fr/hot/1/1/3.png", optsForever, now, out _) == TileLookupKind.Fresh,
            $"count={lruStats.TileCount}");

        cache.Store("tile.openstreetmap.fr/hot/1/1/1.png", pngBytes, "image/png", optsForever, now);
        var cleared = cache.Clear();
        Check("Clear removes all cached tiles and resets memory LRU",
            cleared.TileCount == 0 && cleared.TotalBytes == 0
            && cache.MemoryCacheCount == 0 && cache.MemoryCacheBytes == 0);

        // In-process memory LRU: serves hot tiles with zero disk reads and evicts oldest under cap.
        var memDir = Path.Combine(temporary, "tile-cache-mem");
        var smallMemCache = new TileCache(memDir, maxMemoryBytes: 2200);
        smallMemCache.Store("tile.openstreetmap.fr/hot/2/1/1.png", tinyPayload, "image/png", opts30, now);
        smallMemCache.Store("tile.openstreetmap.fr/hot/2/1/2.png", tinyPayload, "image/png", opts30, now);
        Check("memory LRU holds two 1 KB tiles within 2200-byte budget",
            smallMemCache.MemoryCacheCount == 2 && smallMemCache.MemoryCacheBytes == 2048);

        // Promote tile 1 to MRU, then insert tile 3 -> tile 2 is evicted from memory while tile 1 & 3 stay hot.
        Check("TryReadMemory promotes accessed tile and detects Fresh/Expired status",
            smallMemCache.TryReadMemory("tile.openstreetmap.fr/hot/2/1/1.png", opts30, now.AddDays(1), out var memKindFresh, out var memHit)
            && memKindFresh == TileLookupKind.Fresh && memHit != null
            && smallMemCache.TryReadMemory("tile.openstreetmap.fr/hot/2/1/1.png", opts30, now.AddDays(31), out var memKindExp, out var memStale)
            && memKindExp == TileLookupKind.Expired && memStale != null);

        smallMemCache.Store("tile.openstreetmap.fr/hot/2/1/3.png", tinyPayload, "image/png", opts30, now);
        Check("memory LRU evicts least-recently-used tile while keeping promoted tile hot",
            smallMemCache.MemoryCacheCount == 2
            && smallMemCache.TryReadMemory("tile.openstreetmap.fr/hot/2/1/1.png", opts30, now, out _, out _)
            && !smallMemCache.TryReadMemory("tile.openstreetmap.fr/hot/2/1/2.png", opts30, now, out _, out _)
            && smallMemCache.TryReadMemory("tile.openstreetmap.fr/hot/2/1/3.png", opts30, now, out _, out _));

        // Tile 2 still exists on disk and re-populates memory LRU on TryRead.
        Check("disk fallback reloads memory-evicted tile back into memory LRU",
            smallMemCache.TryRead("tile.openstreetmap.fr/hot/2/1/2.png", opts30, now, out var diskReloaded) == TileLookupKind.Fresh
            && diskReloaded != null
            && smallMemCache.TryReadMemory("tile.openstreetmap.fr/hot/2/1/2.png", opts30, now, out _, out _));

        // Prune removes expired entries from both disk and memory LRU.
        smallMemCache.Prune(opts30, now.AddDays(31), removeExpired: true);
        Check("Prune evicts deleted tiles from memory LRU as well as disk",
            smallMemCache.MemoryCacheCount == 0 && smallMemCache.MemoryCacheBytes == 0);
    }

    private static void TestCustomSources(string temporary)
    {
        var path = Path.Combine(temporary, "custom-sources", "custom-sources.json");
        var valid = "[{\"id\":\"custom.windy\",\"name\":\"Windy\",\"url\":"
            + "\"https://tiles.example/{z}/{x}/{y}.png\",\"tileSize\":512,\"minZoom\":1,"
            + "\"maxZoom\":20,\"subdomains\":\"a1-\",\"attribution\":\"Example\",\"tms\":true}]";
        Check("custom sources start absent", CustomSourceStore.LoadJsonFromFile(path) == null);
        Check("a valid custom source list is saved", CustomSourceStore.SaveJsonToFile(valid, path));
        var loaded = CustomSourceStore.LoadJsonFromFile(path);
        Check("custom sources survive a fresh host read",
            loaded != null && loaded.Contains("\"custom.windy\"") && loaded.Contains("\"tileSize\":512")
            && loaded.Contains("\"subdomains\":\"a1\"") && loaded.Contains("\"tms\":true"),
            loaded);

        File.WriteAllText(path, valid, new UTF8Encoding(false));
        var before = File.ReadAllText(path);
        Check("invalid custom source JSON is rejected without replacing the file",
            !CustomSourceStore.SaveJsonToFile("not json", path)
            && File.ReadAllText(path) == before);
        Check("oversized custom source data is rejected",
            !CustomSourceStore.SaveJsonToFile("[" + new string('x', 128 * 1024) + "]", path));

        var duplicates = "["
            + "{\"id\":\"custom.same\",\"name\":\"One\",\"url\":\"https://a.example.com/{z}/{x}/{y}\"},"
            + "{\"id\":\"custom.same\",\"name\":\"Two\",\"url\":\"https://b.example.com/{z}/{x}/{y}\"}]";
        Check("host persistence validates and de-duplicates custom sources",
            CustomSourceStore.SaveJsonToFile(duplicates, path)
            && Regex.Matches(CustomSourceStore.LoadJsonFromFile(path), "\"id\":").Count == 1);
        Check("custom source writes leave no temporary files",
            !Directory.GetFiles(Path.GetDirectoryName(path), "*.tmp").Any()
            && !Directory.GetFiles(Path.GetDirectoryName(path), "*.old").Any());
    }

    private static void TestViewerBuildId(string temporary)
    {
        var folder = Path.Combine(temporary, "viewer-build-id");
        Directory.CreateDirectory(Path.Combine(folder, "nested"));
        File.WriteAllText(Path.Combine(folder, "app.js"), "alpha");
        File.WriteAllText(Path.Combine(folder, "nested", "style.css"), "beta");
        var first = ViewerBuildId.Compute(folder, 1);
        var again = ViewerBuildId.Compute(folder, 1);
        Check("viewer build id is stable", first == again, first);
        Check("viewer build id is a short lowercase hash",
            first.Length == 12 && first.All(c => (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')), first);
        File.WriteAllText(Path.Combine(folder, "app.js"), "changed");
        Check("viewer content invalidates its cache id", ViewerBuildId.Compute(folder, 1) != first);
        Check("viewer protocol participates in the cache id",
            ViewerBuildId.Compute(folder, 2) != ViewerBuildId.Compute(folder, 1));
        var host = (string)typeof(TrailViewerPanel)
            .GetField("AppHost", BindingFlags.NonPublic | BindingFlags.Static)
            .GetValue(null);
        Check("the live WebView host is a content hash",
            Regex.IsMatch(host, "^app-[0-9a-f]{12}\\.trailviewer\\.example$"), host);
        Check("the live WebView host does not contain the release version", !host.Contains("1-17-0"), host);
        Check("protocol and preference schema versions stay independent",
            BuildInfo.ViewerProtocolVersion > 0 && BuildInfo.PreferencesSchemaVersion > 0,
            $"{BuildInfo.ViewerProtocolVersion}/{BuildInfo.PreferencesSchemaVersion}");
    }

    private static void TestProductIdentity(string temporary)
    {
        Check("current identity is TrailViewer", PluginIdentity.Name == "TrailViewer");
        Check("legacy identity is isolated for migration", PluginIdentity.LegacyName == "GpxViewer");

        var legacyPreferences = Path.Combine(temporary, "legacy-preferences", "viewer-settings.txt");
        var currentPreferences = Path.Combine(temporary, "current-preferences", "viewer-settings.txt");
        Directory.CreateDirectory(Path.GetDirectoryName(legacyPreferences));
        File.WriteAllLines(legacyPreferences, new[] { "layer=terrain", "pins=0" });
        Check("legacy preferences migrate to the current product directory",
            ViewerPreferences.MigrateLegacyFile(legacyPreferences, currentPreferences)
            && File.Exists(currentPreferences) && !File.Exists(legacyPreferences),
            currentPreferences);
        Check("migrated preference values remain valid",
            ViewerPreferences.QueryFromFile(currentPreferences) == "layer=terrain&pins=0");

        var legacyProfile = Path.Combine(temporary, "legacy-profile");
        var currentProfile = Path.Combine(temporary, "current-profile");
        Directory.CreateDirectory(legacyProfile);
        File.WriteAllText(Path.Combine(legacyProfile, "marker"), "kept");
        Check("legacy WebView profile moves to the current name",
            TrailViewerPanel.MigrateLegacyProfile(legacyProfile, currentProfile)
            && Directory.Exists(currentProfile) && !Directory.Exists(legacyProfile));

        var legacyLog = Path.Combine(temporary, "legacy-log", "log.txt");
        var currentLog = Path.Combine(temporary, "current-log", "log.txt");
        Directory.CreateDirectory(Path.GetDirectoryName(legacyLog));
        File.WriteAllText(legacyLog, "old log");
        Check("legacy log moves to the current product directory",
            Log.MigrateLegacyFile(legacyLog, currentLog)
            && File.Exists(currentLog) && !File.Exists(legacyLog));
    }

    private static void TestCustomSourceEncryption(string temporary)
    {
        const string fakeKey = "0123456789abcdef0123456789abcdef";
        var binFile = Path.Combine(temporary, "secrets", "custom-sources.bin");
        var json = "[{\"id\":\"custom.tdt1\",\"name\":\"Tianditu Road\","
            + $"\"url\":\"https://t{{s}}.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={{z}}&TILEROW={{y}}&TILECOL={{x}}&tk={fakeKey}\","
            + $"\"overlayUrl\":\"https://t{{s}}.tianditu.gov.cn/cva_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cva&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={{z}}&TILEROW={{y}}&TILECOL={{x}}&tk={fakeKey}\","
            + "\"subdomains\":\"01234567\",\"minZoom\":1,\"maxZoom\":18,\"tileSize\":256}]";
        Check("CustomSourceStore encrypts saved custom sources",
            CustomSourceStore.SaveJsonToFile(json, binFile) && File.Exists(binFile));
        var storedText = Encoding.UTF8.GetString(File.ReadAllBytes(binFile));
        Check("encrypted custom sources file does not contain plaintext API key",
            !storedText.Contains(fakeKey));
        var loaded = CustomSourceStore.LoadJsonFromFile(binFile) ?? string.Empty;
        Check("encrypted custom sources round-trip URL and overlayUrl for current Windows user",
            loaded.Contains("vec_w/wmts") && loaded.Contains("cva_w/wmts") && loaded.Contains(fakeKey));

        var legacyFile = Path.Combine(temporary, "legacy-custom-sources.json");
        File.WriteAllText(legacyFile, json, new UTF8Encoding(false));
        var loadedLegacy = CustomSourceStore.LoadJsonFromFile(legacyFile) ?? string.Empty;
        Check("CustomSourceStore still reads legacy plaintext JSON files",
            loadedLegacy.Contains("custom.tdt1") && loadedLegacy.Contains("overlayUrl"));
    }

    private static void TestOverlayTransfer()
    {
        using (var transfer = new OverlayTransfer())
        {
            transfer.Begin("export-1\t2\t..%2F..%2Ftrack.png");
            transfer.Append("export-1\t0\t2\t" + Base64("abc"));
            transfer.Append("export-1\t1\t2\t" + Base64("def"));
            using var result = transfer.Complete("export-1\t2");
            Check("a complete transfer keeps its bytes", ReadText(result.Picture) == "abcdef");
            Check("a complete transfer strips path traversal", result.Name == "track.png", result.Name);
            Check("the completed transfer releases its state", transfer.Complete("export-1\t2") == null);
        }

        using (var transfer = new OverlayTransfer())
        {
            transfer.Begin("order\t2\torder.png");
            transfer.Append("order\t0\t2\t" + Base64("a"));
            ExpectInvalidData("an out-of-order chunk is rejected", () =>
                transfer.Append("order\t0\t2\t" + Base64("b")));
            Check("a rejected chunk clears the transfer", !transfer.HasData);
        }

        using (var transfer = new OverlayTransfer(4))
        {
            transfer.Begin("limit\t1\tlimit.png");
            ExpectInvalidData("the decoded overlay byte limit is enforced", () =>
                transfer.Append("limit\t0\t1\t" + Base64("12345")));
        }

        using (var transfer = new OverlayTransfer())
        {
            transfer.Begin("bad64\t1\tbad.png");
            ExpectInvalidData("invalid base64 is rejected", () =>
                transfer.Append("bad64\t0\t1\tnot-base64!"));
        }

        using (var transfer = new OverlayTransfer())
        {
            transfer.Begin("short\t2\tshort.png");
            transfer.Append("short\t0\t2\t" + Base64("one"));
            ExpectInvalidData("an incomplete transfer is rejected", () => transfer.Complete("short\t2"));
        }

        using (var transfer = new OverlayTransfer())
        {
            ExpectInvalidData("a transfer header with zero chunks is rejected", () =>
                transfer.Begin("zero\t0\tzero.png"));
        }

        Check("empty file names fall back to overlay.png", OverlayTransfer.SanitiseFileName("") == "overlay.png");
        Check("dot-only file names fall back to overlay.png", OverlayTransfer.SanitiseFileName("..") == "overlay.png");
        Check("Unicode file names are preserved", OverlayTransfer.SanitiseFileName("轨迹.png") == "轨迹.png");
    }

    private static void TestTrackSaveService(string temporary)
    {
        using (var svc = new TrackSaveService())
        {
            var gpx = "<gpx version=\"1.1\"/>";
            var b64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(gpx));
            svc.Begin("s1\t1\t0\tdemo-edited.gpx");
            svc.Append($"s1\t0\t{b64}");
            var payload = svc.Complete("s1");
            Check("track save reassembles UTF-8 GPX payload",
                payload != null && Encoding.UTF8.GetString(payload.Bytes) == gpx
                && !payload.Overwrite && payload.Format == "gpx");

            foreach (var fmt in new[] { "kml", "kmz", "geojson", "tcx", "csv" })
            {
                svc.Begin($"fmt-{fmt}\t1\t1\tdemo-edited.{fmt}\t{fmt}\t1");
                svc.Append($"fmt-{fmt}\t0\t{b64}");
                var fmtPayload = svc.Complete($"fmt-{fmt}");
                var expectOverwrite = fmt == "kml" || fmt == "kmz";
                Check($"track save records {fmt} format and expected overwrite policy",
                    fmtPayload != null && fmtPayload.Format == fmt && fmtPayload.Overwrite == expectOverwrite
                    && fmtPayload.PackRemoteImages == (fmt == "kmz"));
            }

            ExpectInvalidData("track save rejects unsupported export format", () =>
                svc.Begin("bad-fmt\t1\t0\tdemo.fit\tfit"));
        }

        Check("track save maps extensions and dialog filters for all formats",
            TrackSaveService.GetDefaultExtension("geojson") == ".geojson"
            && TrackSaveService.GetDefaultExtension("kmz") == ".kmz"
            && TrackSaveService.GetFileDialogFilter("tcx").Contains("*.tcx")
            && TrackSaveService.GetFileDialogFilter("csv").Contains("*.csv"));

        var folder = Path.Combine(temporary, "tracksave");
        Directory.CreateDirectory(folder);
        var target = Path.Combine(folder, "route.gpx");
        File.WriteAllText(target, "old-gpx");
        TrackSaveService.WriteWithBackup(target, Encoding.UTF8.GetBytes("new-gpx"), createBackup: true);
        Check("track save writes .bak backup before overwriting",
            File.ReadAllText(target + ".bak") == "old-gpx" && File.ReadAllText(target) == "new-gpx");
        TrackSaveService.WriteWithBackup(target, Encoding.UTF8.GetBytes("newer-gpx"), createBackup: true);
        Check("track save preserves original .bak on subsequent overwrites",
            File.ReadAllText(target + ".bak") == "old-gpx" && File.ReadAllText(target) == "newer-gpx");
    }

    private static void TestKmzBuild(string root, string temporary)
    {
        var photo = File.ReadAllBytes(Path.Combine(root, "tests", "fixtures", "photo.png"));
        var photo2 = File.ReadAllBytes(Path.Combine(root, "tests", "fixtures", "photo2.png"));
        var fileRoot = Path.Combine(temporary, "kmz-build-root");
        var albumDir = Path.Combine(fileRoot, "album");
        var mediaDir = Path.Combine(albumDir, "media");
        var sharedDir = Path.Combine(fileRoot, "shared");
        Directory.CreateDirectory(mediaDir);
        Directory.CreateDirectory(sharedDir);

        File.WriteAllBytes(Path.Combine(mediaDir, "local.png"), photo);
        File.WriteAllBytes(Path.Combine(sharedDir, "photo.png"), photo2);
        var outsideSecret = Path.Combine(temporary, "secret.png");
        File.WriteAllBytes(outsideSecret, photo);

        var dataUri = "data:image/png;base64," + Convert.ToBase64String(photo2);
        var kmlText =
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
            + "<kml xmlns=\"http://www.opengis.net/kml/2.2\">\n"
            + "  <Document>\n"
            + "    <Placemark>\n"
            + "      <name>Album Stop</name>\n"
            + "      <description><![CDATA["
            + "<img src=\"media/local.png\" />"
            + "<img src=\"../shared/photo.png\" />"
            + "<img src=\"../../secret.png\" />"
            + $"<img src=\"{dataUri}\" />"
            + "<img src=\"https://example.com/remote.jpg\" />"
            + "]]></description>\n"
            + "      <Point><coordinates>114.3,30.5,100</coordinates></Point>\n"
            + "    </Placemark>\n"
            + "  </Document>\n"
            + "</kml>\n";

        var kmzBytes = KmzArchive.BuildKmzBytes(Encoding.UTF8.GetBytes(kmlText), albumDir, fileRoot);
        var outKmz = Path.Combine(temporary, "built-output.kmz");
        File.WriteAllBytes(outKmz, kmzBytes);

        Check("built KMZ archive is recognized as valid KMZ", KmzArchive.HasDocument(outKmz));
        var extractDir = Path.Combine(temporary, "kmz-build-extract");
        Directory.CreateDirectory(extractDir);
        var extractedKml = KmzArchive.ExtractDocument(outKmz, extractDir);
        var extractedText = File.ReadAllText(extractedKml);
        Check("built KMZ round-trips local image inside archive",
            File.Exists(Path.Combine(extractDir, "media", "local.png"))
            && File.ReadAllBytes(Path.Combine(extractDir, "media", "local.png")).SequenceEqual(photo));
        Check("built KMZ remaps parent-relative image safely inside archive",
            File.Exists(Path.Combine(extractDir, "files", "photo.png"))
            && File.ReadAllBytes(Path.Combine(extractDir, "files", "photo.png")).SequenceEqual(photo2));
        Check("built KMZ extracts embedded data-URI image into files/",
            File.Exists(Path.Combine(extractDir, "files", "embedded-1.png"))
            && File.ReadAllBytes(Path.Combine(extractDir, "files", "embedded-1.png")).SequenceEqual(photo2));
        Check("built KMZ excludes files outside fileRoot and preserves HTTPS URLs",
            !File.Exists(Path.Combine(extractDir, "secret.png"))
            && !File.Exists(Path.Combine(extractDir, "files", "secret.png"))
            && extractedText.Contains("https://example.com/remote.jpg")
            && !extractedText.Contains("data:image/png;base64,"));

        var remoteKml =
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
            + "<kml xmlns=\"http://www.opengis.net/kml/2.2\">\n"
            + "  <Document>\n"
            + "    <Placemark>\n"
            + "      <name>Remote Album</name>\n"
            + "      <description><![CDATA["
            + "<img src=\"https://images.example/ok.png\" />"
            + "<img src=\"https://images.example/dead.png\" />"
            + "]]></description>\n"
            + "      <Point><coordinates>114.3,30.5,100</coordinates></Point>\n"
            + "    </Placemark>\n"
            + "  </Document>\n"
            + "</kml>\n";
        var progressLog = new System.Collections.Generic.List<string>();
        var remoteKmzBytes = KmzArchive.BuildKmzBytesAsync(
            Encoding.UTF8.GetBytes(remoteKml),
            albumDir,
            fileRoot,
            packRemoteImages: true,
            remoteFetcher: (url, _) =>
            {
                if (url == "https://images.example/ok.png")
                    return System.Threading.Tasks.Task.FromResult(
                        new KmzArchive.KmzRemoteImage(photo, ".png"));
                throw new InvalidDataException("simulated 404");
            },
            onProgress: (done, total, fail) =>
            {
                lock (progressLog) progressLog.Add($"{done}/{total}:{fail}");
            }).GetAwaiter().GetResult();
        var remoteKmz = Path.Combine(temporary, "built-remote.kmz");
        File.WriteAllBytes(remoteKmz, remoteKmzBytes);
        var remoteExtractDir = Path.Combine(temporary, "kmz-remote-extract");
        Directory.CreateDirectory(remoteExtractDir);
        var remoteExtractedKml = KmzArchive.ExtractDocument(remoteKmz, remoteExtractDir);
        var remoteExtractedText = File.ReadAllText(remoteExtractedKml);
        Check("KMZ remote packing downloads valid HTTPS image into files/ and keeps failed links untouched",
            File.Exists(Path.Combine(remoteExtractDir, "files", "remote-1.png"))
            && File.ReadAllBytes(Path.Combine(remoteExtractDir, "files", "remote-1.png")).SequenceEqual(photo)
            && remoteExtractedText.Contains("files/remote-1.png")
            && !remoteExtractedText.Contains("https://images.example/ok.png")
            && remoteExtractedText.Contains("https://images.example/dead.png"));
        Check("KMZ remote packing reports initial and final download progress counts",
            progressLog.Count == 3
            && progressLog[0] == "0/2:0"
            && progressLog[progressLog.Count - 1] == "2/2:1"
            && ViewerMessages.TrackSaveProgress("s1", 2, 5, 1) == "trackSaveProgress\ts1\t2\t5\t1",
            string.Join(", ", progressLog));

        var prefixKml =
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
            + "<kml xmlns=\"http://www.opengis.net/kml/2.2\">\n"
            + "  <Document>\n"
            + "    <Placemark>\n"
            + "      <name>Prefix Collision</name>\n"
            + "      <description><![CDATA["
            + "<img src=\"https://images.example/a.png\" />"
            + "<img src=\"https://images.example/a.png?w=800\" />"
            + "]]></description>\n"
            + "      <Point><coordinates>114.3,30.5,100</coordinates></Point>\n"
            + "    </Placemark>\n"
            + "  </Document>\n"
            + "</kml>\n";
        var prefixKmzBytes = KmzArchive.BuildKmzBytesAsync(
            Encoding.UTF8.GetBytes(prefixKml),
            albumDir,
            fileRoot,
            packRemoteImages: true,
            remoteFetcher: (url, _) =>
            {
                if (url == "https://images.example/a.png")
                    return System.Threading.Tasks.Task.FromResult(
                        new KmzArchive.KmzRemoteImage(photo, ".png"));
                throw new InvalidDataException("simulated 404");
            }).GetAwaiter().GetResult();
        var prefixKmz = Path.Combine(temporary, "built-prefix.kmz");
        File.WriteAllBytes(prefixKmz, prefixKmzBytes);
        var prefixExtractDir = Path.Combine(temporary, "kmz-prefix-extract");
        Directory.CreateDirectory(prefixExtractDir);
        var prefixExtractedKml = KmzArchive.ExtractDocument(prefixKmz, prefixExtractDir);
        var prefixExtractedText = File.ReadAllText(prefixExtractedKml);
        Check("KMZ reference replacement does not corrupt longer URL sharing a prefix",
            prefixExtractedText.Contains("\"files/remote-1.png\"")
            && prefixExtractedText.Contains("\"https://images.example/a.png?w=800\"")
            && !prefixExtractedText.Contains("files/remote-1.png?w=800"));

        var directFilesDir = Path.Combine(albumDir, "files");
        Directory.CreateDirectory(directFilesDir);
        var directPhoto = new byte[] { 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x77, 0x88 };
        File.WriteAllBytes(Path.Combine(directFilesDir, "photo.png"), directPhoto);
        var collisionKml =
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
            + "<kml xmlns=\"http://www.opengis.net/kml/2.2\">\n"
            + "  <Document>\n"
            + "    <Placemark>\n"
            + "      <name>Collision</name>\n"
            + "      <description><![CDATA["
            + "<img src=\"../shared/photo.png\" />"
            + "<img src=\"files/photo.png\" />"
            + "]]></description>\n"
            + "      <Point><coordinates>114.3,30.5,100</coordinates></Point>\n"
            + "    </Placemark>\n"
            + "  </Document>\n"
            + "</kml>\n";
        var collisionKmzBytes = KmzArchive.BuildKmzBytesAsync(
            Encoding.UTF8.GetBytes(collisionKml), albumDir, fileRoot).GetAwaiter().GetResult();
        var collisionKmz = Path.Combine(temporary, "built-collision.kmz");
        File.WriteAllBytes(collisionKmz, collisionKmzBytes);
        var collisionExtractDir = Path.Combine(temporary, "kmz-collision-extract");
        Directory.CreateDirectory(collisionExtractDir);
        KmzArchive.ExtractDocument(collisionKmz, collisionExtractDir);
        Check("KMZ preserves both direct files/photo.png and remapped ../shared/photo.png without collision",
            File.Exists(Path.Combine(collisionExtractDir, "files", "photo.png"))
            && File.ReadAllBytes(Path.Combine(collisionExtractDir, "files", "photo.png")).SequenceEqual(directPhoto)
            && File.Exists(Path.Combine(collisionExtractDir, "files", "photo-2.png"))
            && File.ReadAllBytes(Path.Combine(collisionExtractDir, "files", "photo-2.png")).SequenceEqual(photo2));
    }

    private static void TestAtomicFile(string temporary)
    {
        var folder = Path.Combine(temporary, "atomic");
        Directory.CreateDirectory(folder);
        var target = Path.Combine(folder, "overlay.png");
        using var first = new MemoryStream(Encoding.UTF8.GetBytes("first"));
        AtomicFile.Write(target, first);
        Check("an atomic file is published", File.ReadAllText(target) == "first");

        using var second = new MemoryStream(Encoding.UTF8.GetBytes("second"));
        AtomicFile.Write(target, second);
        Check("an existing atomic file is replaced", File.ReadAllText(target) == "second");
        AtomicFile.WriteText(target, "text");
        Check("the shared text writer publishes UTF-8", File.ReadAllText(target) == "text");
        AtomicFile.WriteBytes(target, new byte[] { 1, 2, 3 });
        Check("the shared byte writer publishes exact bytes",
            File.ReadAllBytes(target).SequenceEqual(new byte[] { 1, 2, 3 }));
        Check("no temporary atomic files are left", Directory.GetFiles(folder, "*.tmp").Length == 0);
    }

    private static void TestAttachmentExport(string temporary)
    {
        var source = Path.Combine(temporary, "attachments", "track.gpx");
        Directory.CreateDirectory(Path.GetDirectoryName(source));
        File.WriteAllText(source, "<gpx/>");
        var folder = AttachmentExport.FolderTarget(source);
        Check("attachment folder sits beside the original track",
            folder == Path.Combine(temporary, "attachments", "track-photos"), folder);

        var closing = new AttachmentExport(source);
        var slotsField = typeof(AttachmentExport).GetField(
            "_downloadSlots", BindingFlags.Instance | BindingFlags.NonPublic);
        var slots = slotsField?.GetValue(closing) as SemaphoreSlim;
        Check("attachment download slots are available to the close-race test", slots != null);
        if (slots != null)
        {
            slots.Wait();
            closing.Dispose();
            try
            {
                slots.Release(); // the in-flight DownloadAsync finally block
                Check("closing an attachment export does not dispose active download slots", true);
            }
            catch (ObjectDisposedException)
            {
                Check("closing an attachment export does not dispose active download slots", false);
            }
            closing.Dispose();
        }

        var canceled = new AttachmentExport(source);
        var canceledSlots = slotsField?.GetValue(canceled) as SemaphoreSlim;
        Check("attachment slots are available for the cancellation test", canceledSlots != null);
        if (canceledSlots != null)
        {
            canceledSlots.Wait();
            canceledSlots.Wait();
            canceledSlots.Wait();
            var pending = canceled.DownloadAsync(
                "job-2\t9\tphoto.jpg\t" + Uri.EscapeDataString("https://images.example/photo.jpg"));
            canceled.Dispose();
            var result = pending.GetAwaiter().GetResult();
            Check("a queued download returns a failure after the host closes",
                !result.Ok && result.Detail == "download canceled", result.Detail);
            canceledSlots.Release();
            canceledSlots.Release();
            canceledSlots.Release();
        }

        using (var export = new AttachmentExport(source))
        {
            const string batch = "job-1";
            export.BeginUpload(batch + "\t0\timage-0\t1\t..%2Fphoto.png");
            export.AppendUpload("image-0\t0\t1\t" + Base64("first"));
            var first = export.CompleteUpload(batch + "\t0\timage-0\t1");
            Check("an uploaded attachment is published", first.Ok && File.Exists(first.Path), first.Detail);
            Check("an attachment cannot escape the photo folder",
                Path.GetDirectoryName(first.Path) == folder && File.ReadAllText(first.Path) == "first",
                first.Path);

            export.BeginUpload(batch + "\t1\timage-1\t1\tphoto.png");
            export.AppendUpload("image-1\t0\t1\t" + Base64("second"));
            var second = export.CompleteUploadAsync(batch + "\t1\timage-1\t1")
                .GetAwaiter().GetResult();
            Check("a duplicate attachment name receives a suffix",
                second.Ok && Path.GetFileName(second.Path) == "photo-2.png", second.Path);

            var embedded = Path.Combine(Path.GetDirectoryName(source), "embedded.png");
            File.WriteAllText(embedded, "embedded");
            var local = export.CopyLocalAsync(batch + "\t2\tembedded.png\tembedded.png")
                .GetAwaiter().GetResult();
            Check("an embedded image is copied directly by the host",
                local.Ok && File.ReadAllText(local.Path) == "embedded", local.Detail);
            var escaped = export.CopyLocal(batch + "\t3\tescape.png\t..%2Fescape.png");
            Check("a direct local copy cannot escape the file root", !escaped.Ok);

            using (var resumed = new AttachmentExport(source))
            {
                var state = resumed.ResumeAsync(batch + "\t0,1,2").GetAwaiter().GetResult();
                Check("resume reads the manifest without rewriting completed images",
                    state.Completed.SequenceEqual(new[] { 0, 1, 2 }), string.Join(",", state.Completed));
                Check("resume returns the original export folder", state.Folder == folder, state.Folder);
            }

            File.Delete(second.Path);
            using (var resumed = new AttachmentExport(source))
            {
                var state = resumed.Resume(batch + "\t0,1,2");
                Check("a deleted exported image is scheduled again",
                    state.Completed.SequenceEqual(new[] { 0, 2 }), string.Join(",", state.Completed));
            }

            var manifest = Path.Combine(folder, ".trailviewer-photo-export.json");
            Check("the resume manifest is hidden",
                File.Exists(manifest)
                && (File.GetAttributes(manifest) & FileAttributes.Hidden) != 0);
            File.AppendAllText(source, " ");
            using (var resumed = new AttachmentExport(source))
            {
                var state = resumed.Resume(batch + "\t0,1,2");
                Check("editing the source track invalidates the old manifest", state.Completed.Length == 0);
            }
        }

        Check("external images require HTTPS",
            AttachmentExport.IsAllowedUri("https://images.example/photo.jpg"));
        Check("HTTP image links are rejected",
            !AttachmentExport.IsAllowedUri("http://images.example/photo.jpg"));
        Check("credential-bearing image links are rejected",
            !AttachmentExport.IsAllowedUri("https://user:secret@images.example/photo.jpg"));
        Check("loopback image links are rejected",
            !AttachmentExport.IsAllowedUri("https://127.0.0.1/photo.jpg")
            && !AttachmentExport.IsAllowedUri("https://localhost/photo.jpg"));
        Check("private-network image links are rejected",
            !AttachmentExport.IsAllowedUri("https://192.168.1.4/photo.jpg")
            && !AttachmentExport.IsAllowedUri("https://[fd00::1]/photo.jpg"));
        Check("multicast and reserved image links are rejected",
            !AttachmentExport.IsAllowedUri("https://224.0.0.1/photo.jpg")
            && !AttachmentExport.IsAllowedUri("https://240.0.0.1/photo.jpg")
            && !AttachmentExport.IsAllowedUri("https://198.18.0.1/photo.jpg")
            && !AttachmentExport.IsAllowedUri("https://192.0.2.1/photo.jpg")
            && !AttachmentExport.IsAllowedUri("https://198.51.100.1/photo.jpg")
            && !AttachmentExport.IsAllowedUri("https://203.0.113.1/photo.jpg")
            && !AttachmentExport.IsAllowedUri("https://[::]/photo.jpg")
            && !AttachmentExport.IsAllowedUri("https://[2001:db8::1]/photo.jpg"));
        Check("a TUN proxy fake address is allowed only after hostname resolution",
            !AttachmentExport.IsAllowedUri("https://198.18.1.1/photo.jpg")
            && !AttachmentExport.IsBlockedResolved(
                System.Net.IPAddress.Parse("198.18.1.1"))
            && AttachmentExport.IsBlockedResolved(
                System.Net.IPAddress.Parse("192.168.1.4")));
        Check("the IPv6 unspecified address is blocked",
            !AttachmentExport.IsAllowedUri("https://[::]/photo.jpg")
            && AttachmentExport.IsBlockedResolved(System.Net.IPAddress.IPv6None));
        using (var fallbackSource = new MemoryStream(new byte[] { 1, 2, 3, 4 }))
        {
            fallbackSource.Position = 3;
            AttachmentExport.PrepareFallbackSource(fallbackSource);
            Check("an attachment stream is rewound before the fallback copy",
                fallbackSource.Position == 0);
        }
        var signatures = new[]
        {
            AttachmentExport.ImageExtensionFor(new byte[] { 0xff, 0xd8, 0xff, 0xe0 }),
            AttachmentExport.ImageExtensionFor(new byte[] { 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a }),
            AttachmentExport.ImageExtensionFor(new byte[] { 0x47, 0x49, 0x46, 0x38, 0x39, 0x61 }),
            AttachmentExport.ImageExtensionFor(new byte[] {
                0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50 }),
            AttachmentExport.ImageExtensionFor(new byte[] {
                0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66 }),
        };
        Check("supported image signatures are recognised",
            signatures.SequenceEqual(new[] { ".jpg", ".png", ".gif", ".webp", ".avif" }),
            string.Join(",", signatures));
        Check("a disguised non-image payload is rejected",
            AttachmentExport.ImageExtensionFor(Encoding.UTF8.GetBytes("<html>not an image</html>")) == null);
    }

    private static void TestViewerMessages()
    {
        string routed = null;
        var statsRequested = false;
        var cacheCleared = false;
        var playbackEvents = new System.Collections.Generic.List<bool>();
        var router = new ViewerMessageRouter(new ViewerMessageActions
        {
            BeginAttachment = body => routed = body,
            RequestTileCacheStats = () => statsRequested = true,
            ClearTileCache = () => cacheCleared = true,
            PlaybackState = active => playbackEvents.Add(active),
        });
        router.Route("attachmentbegin\tjob\theader");
        router.Route("tile-cache\tstats");
        router.Route("tile-cache\tclear");
        router.Route("playback-state\t1");
        router.Route("playback-state\t0");
        Check("the host message router dispatches attachment headers",
            routed == "job\theader", routed);
        Check("the host message router dispatches tile cache stats and clear commands",
            statsRequested && cacheCleared);
        Check("the host message router dispatches playback-state toggles",
            playbackEvents.Count == 2 && playbackEvents[0] && !playbackEvents[1]);
        Check("tile cache host messages format byte counts and tile totals",
            ViewerMessages.TileCacheStats(1024, 3) == "tileCacheStats\t1024\t3"
            && ViewerMessages.TileCacheCleared(0, 0) == "tileCacheCleared\t0\t0");
        Check("clipboard failure uses a string WebMessage with an explicit false flag",
            ViewerMessages.ClipboardResult("clip-1", false, "denied")
                == "clipboardResult\tclip-1\t0\tdenied");
        var failed = new AttachmentResult("job-1", 7, false, "/tmp/photo one.jpg", "write failed");
        Check("attachment failure uses the shared WebMessage contract",
            ViewerMessages.AttachmentResult(failed)
                == "attachmentResult\tjob-1\t7\t0\t%2Ftmp%2Fphoto%20one.jpg\twrite%20failed");
        var resumed = new AttachmentResumeResult("job-1", new[] { 1, 3 }, "/tmp/photo one");
        Check("attachment resume uses the shared WebMessage contract",
            ViewerMessages.AttachmentResume(resumed)
                == "attachmentResume\tjob-1\t1,3\t%2Ftmp%2Fphoto%20one");
        Check("attachment resume failures preserve the batch",
            ViewerMessages.AttachmentResumeFailure("job-1") == "attachmentResume\tjob-1\t\t");
        Check("overlay result callbacks avoid script source",
            ViewerMessages.OverlayExported("/tmp/a b.png") == "overlayExported\t%2Ftmp%2Fa%20b.png"
            && ViewerMessages.OverlayFailed("bad 'file'")
                == "overlayFailed\tbad%20%27file%27");
        Check("key callbacks use URL-encoded WebMessages",
            ViewerMessages.PressKey("m") == "pressKey\tm");

        // >70 KB UTF-8 JSON payloads must not crash .NET 4.6.2 Uri.EscapeDataString (65519 char limit)
        var longChinese = string.Concat(Enumerable.Repeat("武功山反穿大环线轨迹更新日志说明。", 1800));
        var bigJson = "{\"items\":\"" + longChinese + "\"}";
        Check("TrackImportList encodes >70 KB UTF-8 JSON with Base64 safely",
            ViewerMessages.TrackImportList("id-big", bigJson) == "trackImportList\tid-big\t" + Base64(bigJson));
        Check("UpdateStatus encodes >70 KB UTF-8 JSON with Base64 safely",
            ViewerMessages.UpdateStatus(bigJson) == "updateStatus\t" + Base64(bigJson));
    }

    private static void TestRecapPeakStore(string temporary)
    {
        var storePath = Path.Combine(temporary, "recap-peaks-test.json");
        var pts16 = string.Join(",", Enumerable.Range(0, 16).Select(i => (i % 2 == 0 ? 30.1 + i * 0.001 : 114.2 + i * 0.001).ToString("F4", System.Globalization.CultureInfo.InvariantCulture)));
        var pts48 = string.Join(",", Enumerable.Range(0, 48).Select(i => (i % 2 == 0 ? 31.1 + i * 0.001 : 115.2 + i * 0.001).ToString("F4", System.Globalization.CultureInfo.InvariantCulture)));
        var pts240 = string.Join(",", Enumerable.Range(0, 240).Select(i => (i % 2 == 0 ? 32.1 + i * 0.0002 : 116.2 + i * 0.0002).ToString("F4", System.Globalization.CultureInfo.InvariantCulture)));
        var ptsOdd = string.Join(",", Enumerable.Range(0, 17).Select(i => "30.1000"));
        var ptsTooLong = string.Join(",", Enumerable.Range(0, 302).Select(i => "30.1000"));
        var payload = "{\"v\":1,\"customNames\":{},\"personalPeaks\":[],\"routeFingerprints\":["
            + "{\"name\":\"路线16\",\"core\":\"山A\",\"pts\":[" + pts16 + "],\"distKm\":5.2,\"asc\":300,\"loop\":false},"
            + "{\"name\":\"路线48\",\"core\":\"山B\",\"pts\":[" + pts48 + "],\"distKm\":12.8,\"asc\":900,\"loop\":true},"
            + "{\"name\":\"路线240\",\"core\":\"山C\",\"pts\":[" + pts240 + "],\"distKm\":38.5,\"asc\":2400,\"loop\":false},"
            + "{\"name\":\"非法奇数\",\"core\":\"山D\",\"pts\":[" + ptsOdd + "],\"distKm\":6.0,\"asc\":200,\"loop\":false},"
            + "{\"name\":\"超长点位\",\"core\":\"山E\",\"pts\":[" + ptsTooLong + "],\"distKm\":60.0,\"asc\":3000,\"loop\":false}"
            + "]}";
        var saved = RecapPeakStore.SaveJsonToFile(payload, storePath);
        var loaded = RecapPeakStore.LoadJsonFromFile(storePath) ?? "";
        Check("RecapPeakStore round-trips variable-length 16/48/240 fingerprints",
            saved && loaded.Contains("路线16") && loaded.Contains("路线48") && loaded.Contains("路线240"),
            loaded);
        Check("RecapPeakStore rejects odd-length and >300-length fingerprints",
            !loaded.Contains("非法奇数") && !loaded.Contains("超长点位"),
            loaded);

        // Surgical XML <name> update on KML/GPX preserves description, folders, and waypoints
        var kmlPath = Path.Combine(temporary, "sync-name-test.kml");
        var kmlOrig = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<kml><Document><name>111</name><description>保留简介 &amp; 标注</description><Folder><name>轨迹</name><Placemark><name>航点A</name></Placemark></Folder></Document></kml>";
        File.WriteAllText(kmlPath, kmlOrig, System.Text.Encoding.UTF8);
        var kmlUpdated = TrailViewerPanel.TryUpdateXmlTrackName(kmlPath, "少太 & 嵩山");
        var kmlAfter = File.ReadAllText(kmlPath, System.Text.Encoding.UTF8);
        Check("TryUpdateXmlTrackName updates KML Document <name> without touching Folder/Placemark/description",
            kmlUpdated
            && kmlAfter.Contains("<Document><name>少太 &amp; 嵩山</name><description>保留简介 &amp; 标注</description>")
            && kmlAfter.Contains("<Folder><name>轨迹</name><Placemark><name>航点A</name></Placemark></Folder>"),
            kmlAfter);

        var gpxPath = Path.Combine(temporary, "sync-name-test.gpx");
        var gpxOrig = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<gpx><wpt lat=\"30\" lon=\"114\"><name>补给点</name></wpt><trk><name>Active Log</name><trkseg></trkseg></trk></gpx>";
        File.WriteAllText(gpxPath, gpxOrig, System.Text.Encoding.UTF8);
        var gpxUpdated = TrailViewerPanel.TryUpdateXmlTrackName(gpxPath, "双峰山小环线");
        var gpxAfter = File.ReadAllText(gpxPath, System.Text.Encoding.UTF8);
        Check("TryUpdateXmlTrackName updates GPX <trk><name> without touching <wpt><name>",
            gpxUpdated
            && gpxAfter.Contains("<wpt lat=\"30\" lon=\"114\"><name>补给点</name></wpt>")
            && gpxAfter.Contains("<trk><name>双峰山小环线</name><trkseg></trkseg></trk>"),
            gpxAfter);
    }

    private static void TestDnsValidationAndBuildId()
    {
        var prevResolver = AttachmentExport.DnsResolverForTest;
        try
        {
            // 3.1: NodeProber blocks custom tile domain that resolves to RFC1918 private IP
            AttachmentExport.DnsResolverForTest = host =>
                string.Equals(host, "private-tile.example.test", StringComparison.OrdinalIgnoreCase)
                    ? new[] { System.Net.IPAddress.Parse("10.0.0.5") }
                    : new[] { System.Net.IPAddress.Parse("93.184.216.34") };

            var customMatchers = TileCache.BuildCustomHostMatchers("[{\"url\":\"https://private-tile.example.test/{z}/{x}/{y}.png\"}]");
            var probeBlocked = NodeProber.ProbeAsync(
                "https://private-tile.example.test/1/2/3.png", 2000, customMatchers, CancellationToken.None).GetAwaiter().GetResult();
            Check("NodeProber blocks domain resolving to RFC1918 private IP",
                !probeBlocked.Ok && probeBlocked.Reason == "invalid",
                probeBlocked.Reason);

            // 3.1: Cancelling one caller of EnsurePublicHostAsync does not poison a concurrent caller for the same host
            using var gate = new ManualResetEventSlim(false);
            AttachmentExport.DnsResolverForTest = _ =>
            {
                gate.Wait(2000);
                return new[] { System.Net.IPAddress.Parse("93.184.216.34") };
            };
            var hostChecks = new System.Collections.Concurrent.ConcurrentDictionary<string, System.Threading.Tasks.Task<bool>>(StringComparer.OrdinalIgnoreCase);
            var uri = new Uri("https://shared-cdn.example.test/photo.jpg");
            using var cts1 = new CancellationTokenSource();
            var t1 = AttachmentExport.EnsurePublicHostAsync(uri, hostChecks, cts1.Token);
            var t2 = AttachmentExport.EnsurePublicHostAsync(uri, hostChecks, CancellationToken.None);
            cts1.Cancel();
            var t1Canceled = false;
            try { t1.GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { t1Canceled = true; }
            gate.Set();
            var t2Succeeded = false;
            try { t2.GetAwaiter().GetResult(); t2Succeeded = true; }
            catch { t2Succeeded = false; }
            Check("EnsurePublicHostAsync isolates single-caller cancellation from concurrent callers",
                t1Canceled && t2Succeeded,
                $"t1Canceled={t1Canceled}, t2Succeeded={t2Succeeded}");

            // 3.5: Precomputed ViewerBuildId is embedded at build time
            Check("BuildInfo.PrecomputedViewerBuildId is precomputed at build time",
                !string.IsNullOrWhiteSpace(BuildInfo.PrecomputedViewerBuildId)
                && BuildInfo.PrecomputedViewerBuildId.Length == 12,
                BuildInfo.PrecomputedViewerBuildId);

            // 5.2: Windows reserved device names with extensions (CON.foo) are blocked
            Check("SanitizeTrackBaseName blocks reserved Windows device names with extensions",
                TrailViewerPanel.SanitizeTrackBaseName("CON.foo") == string.Empty
                && TrailViewerPanel.SanitizeTrackBaseName("NUL.gpx") == string.Empty
                && TrailViewerPanel.SanitizeTrackBaseName("COM1.txt") == string.Empty
                && TrailViewerPanel.SanitizeTrackBaseName("武功山反穿") == "武功山反穿");
            Check("OverlayTransfer.SanitiseFileName blocks reserved Windows device names with extensions",
                OverlayTransfer.SanitiseFileName("CON.foo.png") == "overlay.png"
                && OverlayTransfer.SanitiseFileName("LPT1.png") == "overlay.png");

            // 5.2: UpdateChecker.VerifyPluginPackage rejects Zip Slip path traversal entries
            var slipZip = Path.Combine(Path.GetTempPath(), "tv-slip-" + Guid.NewGuid().ToString("N") + ".qlplugin");
            try
            {
                using (var archive = ZipFile.Open(slipZip, ZipArchiveMode.Create))
                {
                    WriteEntry(archive, "QuickLook.Plugin.Metadata.config", "<Metadata />");
                    WriteEntry(archive, "../evil.dll", "payload");
                }
                var sha = UpdateChecker.ComputeFileSha256(slipZip);
                ExpectInvalidData("UpdateChecker rejects .qlplugin containing Zip Slip traversal entry",
                    () => UpdateChecker.VerifyPluginPackage(slipZip, sha));
            }
            finally
            {
                try { if (File.Exists(slipZip)) File.Delete(slipZip); } catch { }
            }
        }
        finally
        {
            AttachmentExport.DnsResolverForTest = prevResolver;
        }
    }

    private static string Base64(string text) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes(text));

    private static string ReadText(Stream stream)
    {
        stream.Position = 0;
        using var reader = new StreamReader(stream, Encoding.UTF8, true, 1024, true);
        return reader.ReadToEnd();
    }

    private static void WriteEntry(ZipArchive archive, string name, string text)
    {
        var entry = archive.CreateEntry(name, CompressionLevel.Optimal);
        using var writer = new StreamWriter(entry.Open(), new UTF8Encoding(false));
        writer.Write(text);
    }

    private static void WriteEntry(ZipArchive archive, string name, byte[] bytes)
    {
        var entry = archive.CreateEntry(name, CompressionLevel.Optimal);
        using var stream = entry.Open();
        stream.Write(bytes, 0, bytes.Length);
    }

    private static void ExpectInvalidData(string what, Action action)
    {
        try
        {
            action();
            Check(what, false, "no exception");
        }
        catch (InvalidDataException)
        {
            Check(what, true);
        }
    }

    private static void Check(string what, bool okay, string detail = null)
    {
        Console.WriteLine($"{(okay ? "PASS" : "FAIL")}  host: {what}{(detail == null ? "" : "  (" + detail + ")")}");
        if (!okay)
            _failures++;
    }

    private static void TestUpdateChecker(string temporary)
    {
        Check("update checker compares semantic versions accurately",
            UpdateChecker.CompareVersions("v1.30.0", "1.29.0") > 0
            && UpdateChecker.CompareVersions("1.29.0", "v1.29.0") == 0
            && UpdateChecker.CompareVersions("1.29.0", "1.29.0-beta.1") > 0
            && UpdateChecker.CompareVersions("1.28.9", "1.29.0") < 0);
        Check("update checker enforces GitHub HTTPS allowlist for assets and release pages",
            UpdateChecker.IsAllowedReleaseAssetUrl("https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/download/v1.30.0/pkg.qlplugin")
            && UpdateChecker.IsAllowedReleaseAssetUrl("https://objects.githubusercontent.com/github-production-release-asset/123")
            && UpdateChecker.IsAllowedReleaseAssetUrl("https://gitcode.com/luluse/QuickLook.Plugin.TrailViewer/releases/download/v1.30.0/pkg.qlplugin")
            && !UpdateChecker.IsAllowedReleaseAssetUrl("https://github.com/other/repo/releases/download/v1.0.0/pkg.qlplugin")
            && !UpdateChecker.IsAllowedReleaseAssetUrl("https://raw.githubusercontent.com/other/repo/main/pkg.qlplugin")
            && !UpdateChecker.IsAllowedReleaseAssetUrl("https://cdn.gitcode.com/foo/pkg.qlplugin")
            && UpdateChecker.IsAllowedReleaseAssetUrl("https://cdn.gitcode.com/foo/pkg.qlplugin", allowMirrorCdn: true)
            && !UpdateChecker.IsAllowedReleaseAssetUrl("http://github.com/a.qlplugin")
            && !UpdateChecker.IsAllowedReleaseAssetUrl("https://evil.example.com/a.qlplugin")
            && UpdateChecker.IsAllowedReleasePageUrl("https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/tag/v1.30.0")
            && UpdateChecker.IsAllowedReleasePageUrl("https://gitcode.com/luluse/QuickLook.Plugin.TrailViewer/releases/tag/v1.30.0")
            && !UpdateChecker.IsAllowedReleasePageUrl("https://github.com/other/repo/releases"));

        var sampleJson =
            "{"
            + "\"tag_name\":\"v1.30.0\","
            + "\"draft\":false,"
            + "\"prerelease\":false,"
            + "\"published_at\":\"2026-11-26T08:00:00Z\","
            + "\"html_url\":\"https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/tag/v1.30.0\","
            + "\"body\":\"### 中文\\n- 新增检查更新\\n\\n### English\\n- Added update checker\","
            + "\"assets\":[{\"name\":\"QuickLook.Plugin.TrailViewer-1.30.0.qlplugin\",\"size\":850000,"
            + "\"browser_download_url\":\"https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/download/v1.30.0/QuickLook.Plugin.TrailViewer-1.30.0.qlplugin\"}]"
            + "}";
        var statePath = Path.Combine(temporary, "update-state.json");
        var fetchCount = 0;
        var firstCheck = UpdateChecker.CheckLatestAsync(
            force: false,
            CancellationToken.None,
            statePath: statePath,
            currentVersion: "1.29.0",
            fetcher: _ => { fetchCount++; return System.Threading.Tasks.Task.FromResult(sampleJson); })
            .GetAwaiter().GetResult();
        Check("update checker detects newer release and extracts bilingual notes",
            firstCheck.Status == "available"
            && firstCheck.HasUpdate
            && firstCheck.LatestVersion == "1.30.0"
            && firstCheck.NotesZh.Contains("新增检查更新")
            && firstCheck.NotesEn.Contains("Added update checker")
            && firstCheck.AssetName == "QuickLook.Plugin.TrailViewer-1.30.0.qlplugin");

        var cachedCheck = UpdateChecker.CheckLatestAsync(
            force: false,
            CancellationToken.None,
            statePath: statePath,
            currentVersion: "1.29.0",
            fetcher: _ => { fetchCount++; return System.Threading.Tasks.Task.FromResult(sampleJson); })
            .GetAwaiter().GetResult();
        Check("update checker reuses 24h cache for background checks without refetching",
            fetchCount == 1 && cachedCheck.FromCache && cachedCheck.HasUpdate);

        var ignored = UpdateChecker.IgnoreVersion("1.30.0", statePath, "1.29.0");
        Check("update checker persists ignored version and clears badge flag",
            ignored.Status == "ignored" && !ignored.HasUpdate && ignored.IgnoredVersion == "1.30.0");

        var validPkg = Path.Combine(temporary, "valid.qlplugin");
        using (var archive = ZipFile.Open(validPkg, ZipArchiveMode.Create))
            WriteEntry(archive, "QuickLook.Plugin.Metadata.config", Encoding.UTF8.GetBytes("<Metadata/>"));
        var validSha = UpdateChecker.ComputeFileSha256(validPkg);
        UpdateChecker.VerifyPluginPackage(validPkg, validSha);
        Check("update checker accepts valid .qlplugin archive containing metadata config and matching SHA256", true);
        ExpectInvalidData("update checker rejects .qlplugin archive when SHA256 mismatches", () =>
            UpdateChecker.VerifyPluginPackage(validPkg, new string('0', 64)));
        ExpectInvalidData("update checker rejects .qlplugin archive when SHA256 is missing", () =>
            UpdateChecker.VerifyPluginPackage(validPkg));

        var gitcodeListJson =
            "[{"
            + "\"tag_name\":\"v1.31.0\","
            + "\"prerelease\":false,"
            + "\"created_at\":\"2026-11-27T08:00:00Z\","
            + "\"body\":\"### 中文\\n- 镜像同步测试\\n\\n## 安装包 / Package\\n```text\\nQuickLook.Plugin.TrailViewer-1.31.0.qlplugin\\n" + validSha + "\\n```\","
            + "\"assets\":[{\"name\":\"QuickLook.Plugin.TrailViewer-1.31.0.qlplugin\",\"size\":860000,"
            + "\"browser_download_url\":\"https://gitcode.com/luluse/QuickLook.Plugin.TrailViewer/releases/download/v1.31.0/QuickLook.Plugin.TrailViewer-1.31.0.qlplugin\"}]"
            + "}]";
        var mirrorStatePath = Path.Combine(temporary, "mirror-state.json");
        var mirrorFallback = UpdateChecker.CheckLatestAsync(
            force: true,
            CancellationToken.None,
            statePath: mirrorStatePath,
            currentVersion: "1.30.1",
            fetcher: _ => System.Threading.Tasks.Task.FromException<string>(new IOException("github unreachable")),
            mirrorFetcher: _ => System.Threading.Tasks.Task.FromResult(gitcodeListJson))
            .GetAwaiter().GetResult();
        Check("update checker falls back to GitCode mirror when GitHub fails and extracts SHA256",
            mirrorFallback.Status == "available"
            && mirrorFallback.Source == "gitcode"
            && mirrorFallback.LatestVersion == "1.31.0"
            && mirrorFallback.ExpectedSha256 == validSha
            && mirrorFallback.AssetUrl.StartsWith("https://gitcode.com/", StringComparison.Ordinal));

        var invalidPkg = Path.Combine(temporary, "invalid.qlplugin");
        using (var archive = ZipFile.Open(invalidPkg, ZipArchiveMode.Create))
            WriteEntry(archive, "readme.txt", Encoding.UTF8.GetBytes("nope"));
        ExpectInvalidData("update checker rejects .qlplugin archive missing metadata config", () =>
            UpdateChecker.VerifyPluginPackage(invalidPkg, UpdateChecker.ComputeFileSha256(invalidPkg)));

        var htmlFallbackState = Path.Combine(temporary, "html-fallback-state.json");
        var htmlFallback = UpdateChecker.CheckLatestAsync(
            force: true,
            CancellationToken.None,
            statePath: htmlFallbackState,
            currentVersion: "1.30.1",
            fetcher: _ => System.Threading.Tasks.Task.FromResult("<html><body>Captive Portal Login</body></html>"),
            mirrorFetcher: _ => System.Threading.Tasks.Task.FromResult(gitcodeListJson))
            .GetAwaiter().GetResult();
        Check("update checker falls back to mirror when primary returns HTML captive portal",
            htmlFallback.Status == "available" && htmlFallback.LatestVersion == "1.31.0" && htmlFallback.Source == "gitcode");

        var bothHtmlState = Path.Combine(temporary, "both-html-state.json");
        var bothHtml = UpdateChecker.CheckLatestAsync(
            force: true,
            CancellationToken.None,
            statePath: bothHtmlState,
            currentVersion: "1.30.1",
            fetcher: _ => System.Threading.Tasks.Task.FromResult("<html>portal 1</html>"),
            mirrorFetcher: _ => System.Threading.Tasks.Task.FromResult("<html>portal 2</html>"))
            .GetAwaiter().GetResult();
        Check("update checker returns error status cleanly when both sources return HTML",
            bothHtml.Status == "error" && !bothHtml.HasUpdate);

        var decoyHash = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        var realHash = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
        var releaseBody = $"Commit: {decoyHash}\n\nSHA256: `{realHash}`";
        Check("update checker extracts SHA256 near marker and ignores unrelated 64-hex strings",
            UpdateChecker.ExtractSha256(releaseBody) == realHash.ToUpperInvariant());

        var largePayload = "{\"v\":1,\"customNames\":{\"k\":\"" + new string('山', 70000) + "\"}}";
        var encodedMsg = ViewerMessages.RecapPeaksData(largePayload);
        Check("recap peaks message encodes payloads larger than 65KB without UriFormatException",
            encodedMsg.StartsWith("recapPeaksData\t", StringComparison.Ordinal) && encodedMsg.Length > 100000);

        var cjkOverBytes = "{\"v\":1,\"customNames\":{\"" + new string('a', 10) + "\":\"" + new string('山', 180000) + "\"}}";
        var cjkPeakPath = Path.Combine(temporary, "cjk-over-limit.json");
        Check("recap peak store rejects CJK payload exceeding UTF-8 byte limit",
            !RecapPeakStore.SaveJsonToFile(cjkOverBytes, cjkPeakPath) && !File.Exists(cjkPeakPath));

        Check("file name sanitizer handles invalid net462 path characters without throwing",
            OverlayTransfer.SanitiseFileName("dir/a|b\"c<d>\u0001.gpx") == "a_b_c_d__.gpx");

        var tldMatcher = TileCache.BuildCustomHostMatchers(
            "[{\"id\":\"bad\",\"url\":\"https://{s}.com/{z}/{x}/{y}.png\",\"subdomains\":[]},"
            + "{\"id\":\"user\",\"url\":\"https://u:p@tile.example.com/{z}/{x}/{y}.png\",\"subdomains\":[]},"
            + "{\"id\":\"ok\",\"url\":\"https://{s}.tile.example.com/{z}/{x}/{y}.png\",\"subdomains\":[\"a\"]}]");
        Check("tile cache matcher rejects TLD-only wildcard and userinfo templates",
            tldMatcher.Count == 1 && tldMatcher[0].CanonicalHost == ".tile.example.com");
        Check("update checker extracts SHA256 when separated by English words like checksum",
            UpdateChecker.ExtractSha256($"SHA-256 checksum: `{realHash}`") == realHash.ToUpperInvariant());
        Check("update checker ignores standalone 64-hex string without SHA256 or qlplugin context",
            UpdateChecker.ExtractSha256($"Reference commit {decoyHash}") == string.Empty);
    }

    private static void TestPanelStateMachines()
    {
        var ed = TrailViewerPanel.EditorSessionState.Inactive;
        Check("inactive editor cannot become dirty",
            TrailViewerPanel.TransitionEditorDirty(ed, true) == TrailViewerPanel.EditorSessionState.Inactive);
        ed = TrailViewerPanel.TransitionEditorActive(ed, true);
        Check("activating editor enters Clean state", ed == TrailViewerPanel.EditorSessionState.Clean);
        ed = TrailViewerPanel.TransitionEditorDirty(ed, true);
        Check("active editor transitions Clean -> Dirty", ed == TrailViewerPanel.EditorSessionState.Dirty);
        Check("re-activating dirty editor preserves Dirty state",
            TrailViewerPanel.TransitionEditorActive(ed, true) == TrailViewerPanel.EditorSessionState.Dirty);
        ed = TrailViewerPanel.TransitionEditorActive(ed, false);
        Check("deactivating dirty editor atomically clears Dirty",
            ed == TrailViewerPanel.EditorSessionState.Inactive);

        var input = TrailViewerPanel.TextInputState.Inactive;
        Check("inactive text input cannot enter IME composing",
            TrailViewerPanel.TransitionTextComposing(input, true) == TrailViewerPanel.TextInputState.Inactive);
        input = TrailViewerPanel.TransitionTextInput(input, true);
        Check("activating text input enters Focused", input == TrailViewerPanel.TextInputState.Focused);
        input = TrailViewerPanel.TransitionTextComposing(input, true);
        Check("focused text input can enter Composing", input == TrailViewerPanel.TextInputState.Composing);
        Check("re-activating composing input preserves Composing",
            TrailViewerPanel.TransitionTextInput(input, true) == TrailViewerPanel.TextInputState.Composing);
        input = TrailViewerPanel.TransitionTextComposing(input, false);
        Check("ending IME composition returns to Focused", input == TrailViewerPanel.TextInputState.Focused);
        input = TrailViewerPanel.TransitionTextComposing(input, true);
        input = TrailViewerPanel.TransitionTextInput(input, false);
        Check("leaving text input atomically clears Composing",
            input == TrailViewerPanel.TextInputState.Inactive);

        var formatted = Log.FormatEvent("warn", "protocol", "unknown-viewer-message", "prefix=bogus\nlen=9");
        Check("Log.FormatEvent formats single-line structured event",
            formatted == "WARN [protocol] unknown-viewer-message prefix=bogus len=9", formatted);

        string unknownPrefix = null;
        var router = new ViewerMessageRouter(new ViewerMessageActions
        {
            UnknownMessage = prefix => unknownPrefix = prefix,
        });
        router.Route("bogus-op\tpayload");
        Check("ViewerMessageRouter reports unrecognized message prefix",
            unknownPrefix == "bogus-op", unknownPrefix ?? "<null>");

        // Wave 2/3 security & XML hygiene regressions
        Check("IsBlocked rejects IPv4-compatible ::/96",
            AttachmentExport.IsBlocked(System.Net.IPAddress.Parse("::127.0.0.1")));
        Check("IsBlocked rejects NAT64 64:ff9b::/96",
            AttachmentExport.IsBlocked(System.Net.IPAddress.Parse("64:ff9b::127.0.0.1")));
        Check("IsBlocked rejects 6to4 2002::/16",
            AttachmentExport.IsBlocked(System.Net.IPAddress.Parse("2002:7f00:0001::1")));
        Check("IsBlocked rejects Teredo 2001:0000::/32",
            AttachmentExport.IsBlocked(System.Net.IPAddress.Parse("2001:0000:4136:e378:8000:63bf:3fff:fdd2")));
        Check("IsBlocked allows public IPv6",
            !AttachmentExport.IsBlocked(System.Net.IPAddress.Parse("2606:4700:4700::1111")));

        var badCustomJson = "[{\"id\":\"custom.a\",\"name\":\"A\",\"url\":\"https://user:pass@tiles.example.com/{z}/{x}/{y}.png\"},"
            + "{\"id\":\"custom.b\",\"name\":\"B\",\"url\":\"https://sub.localhost/{z}/{x}/{y}.png\"},"
            + "{\"id\":\"custom.ok\",\"name\":\"OK\",\"url\":\"https://tiles.example.com/{z}/{x}/{y}.png\"}]";
        var tmpCustom = Path.Combine(Path.GetTempPath(), $"tv-custom-{Guid.NewGuid():n}.json");
        try
        {
            CustomSourceStore.SaveJsonToFile(badCustomJson, tmpCustom);
            var cleanedCustom = CustomSourceStore.LoadJsonFromFile(tmpCustom) ?? string.Empty;
            Check("CustomSourceStore rejects userinfo and .localhost URLs",
                !cleanedCustom.Contains("user:pass") && !cleanedCustom.Contains("sub.localhost") && cleanedCustom.Contains("custom.ok"),
                cleanedCustom);
        }
        finally
        {
            try { if (File.Exists(tmpCustom)) File.Delete(tmpCustom); } catch { }
        }

        Check("UpdateChecker allows official API hosts only",
            UpdateChecker.IsAllowedReleaseApiUrl("https://api.github.com/repos/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest")
            && UpdateChecker.IsAllowedReleaseApiUrl("https://api.gitcode.com/api/v5/repos/luluse/QuickLook.Plugin.TrailViewer/releases")
            && !UpdateChecker.IsAllowedReleaseApiUrl("https://evil.example.com/releases")
            && !UpdateChecker.IsAllowedReleaseApiUrl("http://api.github.com/releases"));

        var tmpXml = Path.Combine(Path.GetTempPath(), $"tv-rename-{Guid.NewGuid():n}.gpx");
        try
        {
            File.WriteAllText(tmpXml, "<?xml version=\"1.0\"?><gpx><!-- <trk><name>Comment</name></trk> --><trk><name>Old</name><trkseg/></trk></gpx>");
            var updated = TrailViewerPanel.TryUpdateXmlTrackName(tmpXml, "NewPeak");
            var content = File.ReadAllText(tmpXml);
            Check("TryUpdateXmlTrackName skips XML comments and updates real <trk><name>",
                updated && content.Contains("<!-- <trk><name>Comment</name></trk> -->") && content.Contains("<trk><name>NewPeak</name>"),
                content);
        }
        finally
        {
            try { if (File.Exists(tmpXml)) File.Delete(tmpXml); } catch { }
        }
    }

    private static void TestHostBoundaryRobustness(string temporary)
    {
        // 1. ViewerMessageRouter ignores null/empty messages safely without throwing
        var unknownCount = 0;
        var router = new ViewerMessageRouter(new ViewerMessageActions
        {
            UnknownMessage = _ => unknownCount++,
        });
        router.Route(null);
        router.Route(string.Empty);
        router.Route("unknown-cmd\tpayload");
        Check("ViewerMessageRouter ignores null/empty messages and routes unknown ones", unknownCount == 1);

        // 2. BuildViewerUrl preserves special characters (Unicode, brackets, quotes, %, #, &) safely
        var specialDir = Path.Combine(temporary, "dir [测试] #1 & 100%");
        Directory.CreateDirectory(specialDir);
        var specialFile = Path.Combine(specialDir, "武功山 [Day 1] 'quoted' & 50% #top.gpx");
        File.WriteAllText(specialFile, "<gpx/>");
        var builtUrl = TrailViewerPanel.BuildViewerUrl(specialFile, Path.GetFileName(specialFile), specialDir);
        var parsedUri = new Uri(builtUrl);
        var queryParts = parsedUri.Query.TrimStart('?').Split('&')
            .Select(p => p.Split(new[] { '=' }, 2))
            .Where(kv => kv.Length == 2)
            .ToDictionary(kv => Uri.UnescapeDataString(kv[0]), kv => Uri.UnescapeDataString(kv[1]));
        var srcUri = new Uri(queryParts["src"]);
        var decodedLeaf = Uri.UnescapeDataString(srcUri.AbsolutePath.TrimStart('/'));
        Check("BuildViewerUrl round-trips Unicode, brackets, quotes, %, #, & cleanly",
            queryParts["name"] == Path.GetFileName(specialFile)
            && decodedLeaf == Path.GetFileName(specialFile),
            builtUrl);

        // 3. OverlayTransfer.SanitiseFileName caps ultra-long filenames while preserving extension
        var longName = new string('山', 220) + "-overlay-9x16.png";
        var sanitisedLong = OverlayTransfer.SanitiseFileName(longName);
        Check("OverlayTransfer.SanitiseFileName caps ultra-long filenames and keeps extension",
            sanitisedLong.Length <= 140 && sanitisedLong.EndsWith(".png", StringComparison.Ordinal),
            $"len={sanitisedLong.Length} name={sanitisedLong}");

        // 4. AtomicFile.Write handles long filenames using short .tv-<guid>.tmp temp names
        var atomicLongDir = Path.Combine(temporary, "atomic-long");
        Directory.CreateDirectory(atomicLongDir);
        var longTarget = Path.Combine(atomicLongDir, new string('a', 120) + ".png");
        AtomicFile.WriteBytes(longTarget, new byte[] { 0x89, 0x50, 0x4e, 0x47 });
        Check("AtomicFile.Write publishes long filenames without leaving temp files",
            File.Exists(longTarget) && Directory.GetFiles(atomicLongDir, "*.tmp").Length == 0);

        // 5. TrackSaveService.Append fails closed and resets state on bad base64 / out-of-order chunks
        using (var saver = new TrackSaveService())
        {
            saver.Begin("save-bad\t2\t0\troute.gpx\tgpx\t0");
            ExpectInvalidData("TrackSaveService.Append rejects invalid base64", () =>
                saver.Append("save-bad\t0\t!!!not-base64!!!"));
            Check("TrackSaveService resets state after malformed Append",
                string.IsNullOrEmpty(saver.CurrentId) && saver.Complete("save-bad") == null);

            saver.Begin("save-ooo\t2\t0\troute.gpx\tgpx\t0");
            ExpectInvalidData("TrackSaveService.Append rejects out-of-order chunk", () =>
                saver.Append("save-ooo\t1\t" + Base64("<gpx/>")));
            Check("TrackSaveService resets state after out-of-order Append",
                string.IsNullOrEmpty(saver.CurrentId) && saver.Complete("save-ooo") == null);
        }

        // 6. SanitizeTrackBaseName handles Unicode, brackets, %, #, &, quotes, control chars, and >200 chars
        var rawBase = "  \u0001[2026] 武功山 & 100% #1 'peak' " + new string('x', 180) + "...  ";
        var cleanBase = TrailViewerPanel.SanitizeTrackBaseName(rawBase);
        Check("SanitizeTrackBaseName strips controls/trailing dots and caps length <= 120",
            cleanBase.Length > 0 && cleanBase.Length <= 120 && cleanBase.Contains("[2026]") && cleanBase.Contains("&") && !cleanBase.EndsWith("."),
            cleanBase);
    }

    private readonly struct PostedKeyRecord
    {
        public readonly uint Msg;
        public readonly int Vk;
        public readonly uint Scan;
        public readonly bool IsUp;
        public readonly bool IsRepeat;

        public PostedKeyRecord(uint msg, int vk, uint scan, bool isUp, bool isRepeat)
        {
            Msg = msg;
            Vk = vk;
            Scan = scan;
            IsUp = isUp;
            IsRepeat = isRepeat;
        }
    }

    private readonly struct InjectedKeyRecord
    {
        public readonly ushort Vk;
        public readonly ushort Scan;
        public readonly IntPtr Extra;

        public InjectedKeyRecord(ushort vk, ushort scan, IntPtr extra)
        {
            Vk = vk;
            Scan = scan;
            Extra = extra;
        }
    }

    private static void TestGlobalKeysStateMachine()
    {
        const int vkReturn = 0x0D;
        const int vkShift = 0x10;
        const int vkEscape = 0x1B;
        const int vkConvert = 0x1C;
        const int vkSpace = 0x20;
        const int vkLeft = 0x25;
        const int vkDigitOne = 0x31;
        const int vkA = 0x41;
        const int vkW = 0x57;
        const int vkF5 = 0x74;
        const uint wmKeyDown = 0x0100;
        const uint wmKeyUp = 0x0101;

        var hwndPreview = new IntPtr(0x1001);
        var hwndModal = new IntPtr(0x1002);
        var hwndExplorer = new IntPtr(0x2001);
        var hwndNotepad = new IntPtr(0x3001);

        var hklZhCn = new IntPtr(0x08040804);
        var hklZhSg = new IntPtr(0x10041004);
        var hklZhHansNeutral = new IntPtr(0x00000004);
        var hklZhCnThirdParty = new IntPtr(unchecked((int)0xE0200804));
        var hklZhCnSignExtended = new IntPtr(unchecked((int)0xF0C00804));
        var hklJaJp = new IntPtr(0x04110411);
        var hklJaThirdParty = new IntPtr(unchecked((int)0xE0010411));
        var hklZhTw = new IntPtr(0x04040404);
        var hklZhHk = new IntPtr(0x0C040C04);
        var hklZhMo = new IntPtr(0x14041404);
        var hklZhHantNeutral = new IntPtr(0x00007C04);
        var hklKoKr = new IntPtr(0x04120412);
        var hklEnUs = new IntPtr(0x04090409);

        // 1. HKL classification across Simplified Chinese, Japanese, Traditional Chinese, Korean, English, Zero
        Check("GlobalKeys classifies Simplified Chinese HKLs as SendDigitOne",
            GlobalKeys.ResolveImeSpaceAction(hklZhCn) == GlobalKeys.ImeSpaceAction.SendDigitOne
            && GlobalKeys.ResolveImeSpaceAction(hklZhSg) == GlobalKeys.ImeSpaceAction.SendDigitOne
            && GlobalKeys.ResolveImeSpaceAction(hklZhHansNeutral) == GlobalKeys.ImeSpaceAction.SendDigitOne
            && GlobalKeys.ResolveImeSpaceAction(hklZhCnThirdParty) == GlobalKeys.ImeSpaceAction.SendDigitOne
            && GlobalKeys.ResolveImeSpaceAction(hklZhCnSignExtended) == GlobalKeys.ImeSpaceAction.SendDigitOne);
        Check("GlobalKeys classifies Japanese HKLs as SendConvert",
            GlobalKeys.ResolveImeSpaceAction(hklJaJp) == GlobalKeys.ImeSpaceAction.SendConvert
            && GlobalKeys.ResolveImeSpaceAction(hklJaThirdParty) == GlobalKeys.ImeSpaceAction.SendConvert
            && GlobalKeys.ResolveImeSpaceAction(new IntPtr(0x0411)) == GlobalKeys.ImeSpaceAction.SendConvert);
        Check("GlobalKeys classifies Traditional Chinese, Korean, English and Zero HKLs as PostSpace",
            GlobalKeys.ResolveImeSpaceAction(hklZhTw) == GlobalKeys.ImeSpaceAction.PostSpace
            && GlobalKeys.ResolveImeSpaceAction(hklZhHk) == GlobalKeys.ImeSpaceAction.PostSpace
            && GlobalKeys.ResolveImeSpaceAction(hklZhMo) == GlobalKeys.ImeSpaceAction.PostSpace
            && GlobalKeys.ResolveImeSpaceAction(hklZhHantNeutral) == GlobalKeys.ImeSpaceAction.PostSpace
            && GlobalKeys.ResolveImeSpaceAction(hklKoKr) == GlobalKeys.ImeSpaceAction.PostSpace
            && GlobalKeys.ResolveImeSpaceAction(hklEnUs) == GlobalKeys.ImeSpaceAction.PostSpace
            && GlobalKeys.ResolveImeSpaceAction(IntPtr.Zero) == GlobalKeys.ImeSpaceAction.PostSpace);

        // Reusable deterministic harness for GlobalKeys state machine
        var onScreen = true;
        var measureActive = false;
        var editorActive = false;
        var editorDirty = false;
        var textInput = false;
        var textComposing = false;
        var nativeModal = false;
        var playbackActive = false;
        var recapActive = false;
        var foreground = hwndPreview;
        var currentHkl = hklZhCn;
        var physicalDown = new System.Collections.Generic.HashSet<int>();
        var firedKeys = new System.Collections.Generic.List<string>();
        var postedKeys = new System.Collections.Generic.List<PostedKeyRecord>();
        var injectedKeys = new System.Collections.Generic.List<InjectedKeyRecord>();
        var pendingAsync = new System.Collections.Generic.Queue<Action>();

        GlobalKeys CreateKeys()
        {
            var keys = new GlobalKeys(
                onScreen: () => onScreen,
                measureActive: () => measureActive,
                textInputActive: () => textInput,
                onKey: k => firedKeys.Add(k),
                editorActive: () => editorActive,
                textComposing: () => textComposing,
                editorDirty: () => editorDirty,
                nativeModalActive: () => nativeModal,
                playbackActive: () => playbackActive,
                recapActive: () => recapActive)
            {
                GetForegroundWindowForTest = () => foreground,
                IsOwnWindowForTest = h => h == hwndPreview || h == hwndModal,
                IsHostWindowForTest = h => h == hwndPreview || h == hwndModal || h == hwndExplorer,
                IsKeyDownForTest = vk => physicalDown.Contains(vk),
                GetKeyboardLayoutForTest = () => currentHkl,
                PostKeyForTest = (msg, vk, scan, up, rep) => postedKeys.Add(new PostedKeyRecord(msg, vk, scan, up, rep)),
                QueueAsyncForTest = work => pendingAsync.Enqueue(work),
                SendInjectedKeyForTest = (vk, scan, extra) => injectedKeys.Add(new InjectedKeyRecord(vk, scan, extra)),
            };
            return keys;
        }

        void ResetEnv()
        {
            onScreen = true;
            measureActive = false;
            editorActive = false;
            editorDirty = false;
            textInput = false;
            textComposing = false;
            nativeModal = false;
            playbackActive = false;
            recapActive = false;
            foreground = hwndPreview;
            currentHkl = hklZhCn;
            physicalDown.Clear();
            firedKeys.Clear();
            postedKeys.Clear();
            injectedKeys.Clear();
            pendingAsync.Clear();
        }

        bool Press(GlobalKeys k, int vk, uint time = 0, IntPtr extra = default)
        {
            if (extra == IntPtr.Zero) physicalDown.Add(vk);
            return k.HandleForTest(vk, keyUp: false, time: time, extraInfo: extra);
        }

        bool Release(GlobalKeys k, int vk, uint time = 0, IntPtr extra = default)
        {
            if (extra == IntPtr.Zero) physicalDown.Remove(vk);
            return k.HandleForTest(vk, keyUp: true, time: time, extraInfo: extra);
        }

        void DrainAsync()
        {
            while (pendingAsync.Count > 0)
                pendingAsync.Dequeue()();
        }

        // 2. Simplified Chinese composing Space -> VK_1 + hold lock + anti-reentrancy
        ResetEnv();
        textInput = true;
        textComposing = true;
        using (var k = CreateKeys())
        {
            var downSwallowed = Press(k, vkSpace, 100);
            Check("zh-CN composing Space is swallowed and queues async VK_1",
                downSwallowed && k.Reason == "space-ime-commit" && pendingAsync.Count == 1 && postedKeys.Count == 0,
                k.Reason);

            // Fast tap: KeyUp arrives before async worker executes -> injection still runs while still composing
            var upSwallowed = Release(k, vkSpace, 120);
            DrainAsync();
            Check("zh-CN fast Space tap swallows KeyUp without PostSpace and still injects VK_1 with self tag",
                upSwallowed && k.Reason == "space-ime-commit-up" && postedKeys.Count == 0
                && injectedKeys.Count == 1
                && injectedKeys[0].Vk == vkDigitOne && injectedKeys[0].Scan == 0x02
                && injectedKeys[0].Extra == GlobalKeys.SelfInjectedExtraInfo);

            // Self-injected VK_1 re-entering hook during editor mode must pass through untouched
            textInput = false;
            textComposing = false;
            editorActive = true;
            var selfInjectedDown = Press(k, vkDigitOne, 130, GlobalKeys.SelfInjectedExtraInfo);
            var selfInjectedUp = Release(k, vkDigitOne, 135, GlobalKeys.SelfInjectedExtraInfo);
            Check("self-injected VK_1 passes through hook without triggering editor shortcut",
                !selfInjectedDown && !selfInjectedUp && k.Reason == "self-injected" && firedKeys.Count == 0,
                k.Reason);

            // Real user VK_1 while editor active still triggers shortcut "1"
            var realOneDown = Press(k, vkDigitOne, 140);
            Release(k, vkDigitOne, 150);
            Check("user-pressed VK_1 while editor active still triggers shortcut 1",
                realOneDown && firedKeys.Count == 1 && firedKeys[0] == "1");
        }

        // 3. Japanese composing Space -> VK_CONVERT (virtual-key mode wScan=0); Shift+Space -> PostSpace fallback
        ResetEnv();
        textInput = true;
        textComposing = true;
        currentHkl = hklJaJp;
        using (var k = CreateKeys())
        {
            var jaDown = Press(k, vkSpace, 200);
            DrainAsync();
            var jaUp = Release(k, vkSpace, 240);
            Check("ja-JP composing Space injects VK_CONVERT in virtual-key mode (wScan=0) and swallows KeyUp",
                jaDown && jaUp && k.Reason == "space-ime-convert-up" && postedKeys.Count == 0
                && injectedKeys.Count == 1
                && injectedKeys[0].Vk == vkConvert && injectedKeys[0].Scan == 0
                && injectedKeys[0].Extra == GlobalKeys.SelfInjectedExtraInfo);

            // Self-injected VK_CONVERT passes straight through
            var selfConvert = Press(k, vkConvert, 250, GlobalKeys.SelfInjectedExtraInfo);
            Check("self-injected VK_CONVERT passes through hook", !selfConvert && k.Reason == "self-injected");

            // Japanese Shift+Space while composing -> safe PostSpace fallback, no SendInput
            injectedKeys.Clear();
            postedKeys.Clear();
            physicalDown.Add(vkShift);
            var shiftSpaceDown = Press(k, vkSpace, 300);
            var shiftSpaceUp = Release(k, vkSpace, 340);
            physicalDown.Remove(vkShift);
            Check("ja-JP composing Shift+Space uses safe PostSpace fallback without SendInput",
                shiftSpaceDown && shiftSpaceUp && pendingAsync.Count == 0 && injectedKeys.Count == 0
                && postedKeys.Count == 2 && postedKeys[0].Msg == wmKeyDown && postedKeys[0].Vk == vkSpace
                && postedKeys[1].Msg == wmKeyUp && postedKeys[1].Vk == vkSpace);
        }

        // 4. Traditional Chinese & Korean composing Space -> safe PostSpace fallback
        foreach (var fallbackHkl in new[] { hklZhTw, hklZhHk, hklKoKr, IntPtr.Zero })
        {
            ResetEnv();
            textInput = true;
            textComposing = true;
            currentHkl = fallbackHkl;
            using var k = CreateKeys();
            var d = Press(k, vkSpace, 400);
            var u = Release(k, vkSpace, 430);
            Check($"fallback HKL 0x{fallbackHkl.ToInt64():X} composing Space posts Space safely without SendInput",
                d && u && pendingAsync.Count == 0 && injectedKeys.Count == 0
                && postedKeys.Count == 2 && postedKeys[0].Msg == wmKeyDown && postedKeys[1].Msg == wmKeyUp);
        }

        // 5. Async pre-injection guard aborts when context changes before worker executes, and allows SaveFileDialog IME
        foreach (var abortCase in new[]
        {
            "compose-ended", "input-blurred", "window-switched", "modal-changed",
            "off-screen", "disposed", "modifier-pressed", "layout-changed",
        })
        {
            ResetEnv();
            textInput = true;
            textComposing = true;
            currentHkl = hklZhCn;
            var k = CreateKeys();
            Press(k, vkSpace, 500);
            switch (abortCase)
            {
                case "compose-ended": textComposing = false; break;
                case "input-blurred": textInput = false; break;
                case "window-switched": foreground = hwndModal; break;
                case "modal-changed": nativeModal = true; break;
                case "off-screen": onScreen = false; break;
                case "disposed": k.Dispose(); break;
                case "modifier-pressed": physicalDown.Add(vkShift); break;
                case "layout-changed": currentHkl = hklJaJp; break;
            }
            DrainAsync();
            Check($"async IME injection aborts on pre-guard failure: {abortCase}", injectedKeys.Count == 0);
            k.Dispose();
        }

        ResetEnv();
        nativeModal = true;
        textInput = true;
        textComposing = true;
        foreground = hwndModal;
        currentHkl = hklJaJp;
        using (var k = CreateKeys())
        {
            Press(k, vkSpace, 600);
            DrainAsync();
            Release(k, vkSpace, 630);
            Check("native modal IME composing Space injects VK_CONVERT when modal stays active",
                injectedKeys.Count == 1 && injectedKeys[0].Vk == vkConvert && injectedKeys[0].Scan == 0);
        }

        // 6. Hold state locking: Space (ImeCommit/ImeConvert/TextInput), Return, Escape
        ResetEnv();
        textInput = true;
        textComposing = true;
        currentHkl = hklZhCn;
        using (var k = CreateKeys())
        {
            Press(k, vkSpace, 1000);
            DrainAsync();
            textComposing = false; // candidate committed while user still holds Space
            var repeatSwallowed = Press(k, vkSpace, 1300);
            var upSwallowed = Release(k, vkSpace, 1350);
            Check("held zh-CN Space stays locked in ImeCommit after composition ends without leaking or posting spaces",
                repeatSwallowed && upSwallowed && injectedKeys.Count == 1 && pendingAsync.Count == 0 && postedKeys.Count == 0);

            // TextInput Space where textInput turns false mid-hold must stay swallowed (never close QuickLook)
            textInput = true;
            textComposing = false;
            Press(k, vkSpace, 2000);
            textInput = false;
            var spaceRepeatAfterBlur = Press(k, vkSpace, 2200);
            var spaceUpAfterBlur = Release(k, vkSpace, 2250);
            Check("held TextInput Space stays swallowed if input blurs mid-hold without posting stray spaces",
                spaceRepeatAfterBlur && spaceUpAfterBlur && postedKeys.Count == 1 && postedKeys[0].Msg == wmKeyDown);

            // TextInput Return where textInput turns false mid-hold must not fire enter/edit-guard
            postedKeys.Clear();
            firedKeys.Clear();
            textInput = true;
            Press(k, vkReturn, 3000);
            textInput = false;
            var retRepeat = Press(k, vkReturn, 3200);
            var retUp = Release(k, vkReturn, 3250);
            Check("held TextInput Return stays swallowed after submit without firing viewer enter",
                retRepeat && retUp && firedKeys.Count == 0 && postedKeys.Count == 1 && postedKeys[0].Msg == wmKeyDown);
        }

        // 7. Cross-window KeyUp suppression (no mis-posting WM_KEYUP to Notepad)
        ResetEnv();
        textInput = true;
        textComposing = false;
        using (var k = CreateKeys())
        {
            Press(k, vkSpace, 4000);
            foreground = hwndNotepad;
            var spaceUp = Release(k, vkSpace, 4100);
            Check("cross-window Space KeyUp resets state and never posts WM_KEYUP to foreign window",
                spaceUp && k.Reason == "space-text-input-up-suppressed"
                && postedKeys.Count == 1 && postedKeys[0].Msg == wmKeyDown);

            postedKeys.Clear();
            foreground = hwndPreview;
            Press(k, vkReturn, 4200);
            foreground = hwndNotepad;
            var retUp = Release(k, vkReturn, 4300);
            Check("cross-window Return KeyUp resets state and never posts WM_KEYUP to foreign window",
                retUp && k.Reason == "return-text-input-up-suppressed"
                && postedKeys.Count == 1 && postedKeys[0].Msg == wmKeyDown);
        }

        // 8. Cross-window lost KeyUp self-healing (window switch, unrelated key reconciliation, and repeat timeout)
        ResetEnv();
        textInput = true;
        textComposing = true;
        currentHkl = hklZhCn;
        using (var k = CreateKeys())
        {
            // 8a. Lose KeyUp across window switch -> Space in Notepad passes through
            Press(k, vkSpace, 5000);
            DrainAsync();
            physicalDown.Remove(vkSpace); // lost KeyUp
            foreground = hwndNotepad;
            var notepadSpace = Press(k, vkSpace, 5100);
            Release(k, vkSpace, 5150);
            Check("lost Space KeyUp self-heals when pressing Space in another window", !notepadSpace);

            // 8b. Lose KeyUp in elevated window -> unrelated key reconciles stale Space/shortcut state
            foreground = hwndPreview;
            textInput = false;
            textComposing = false;
            Press(k, vkW, 5200);
            Check("initial W shortcut fires once", firedKeys.Count == 1 && firedKeys[0] == "w");
            physicalDown.Remove(vkW); // simulate lost KeyUp in elevated window
            Press(k, vkA, 5300); // unrelated key triggers ReconcileLostKeyUps
            Release(k, vkA, 5320);
            Press(k, vkW, 5400);
            Release(k, vkW, 5450);
            Check("lost W KeyUp self-heals on unrelated key so next W fires immediately",
                firedKeys.Count == 2 && firedKeys[1] == "w");

            // 8c. Same window + lost KeyUp with no other key in between -> timeout self-heals
            injectedKeys.Clear();
            textInput = true;
            textComposing = true;
            Press(k, vkSpace, 6000);
            DrainAsync();
            physicalDown.Remove(vkSpace); // lost KeyUp
            Press(k, vkSpace, 8000); // > 1500ms gap in same window
            DrainAsync();
            Release(k, vkSpace, 8050);
            Check("lost Space KeyUp in same window self-heals after repeat timeout",
                injectedKeys.Count == 2);
        }

        // 9. Native modal close race on Esc / Return + _guardedHeld arrow/F5 state changes
        ResetEnv();
        nativeModal = true;
        foreground = hwndModal;
        using (var k = CreateKeys())
        {
            var escDown = Press(k, vkEscape, 9000);
            // Modal closes immediately on Esc KeyDown
            nativeModal = false;
            foreground = hwndPreview;
            var escClosedRepeat = Press(k, vkEscape, 9200);
            var escUp = Release(k, vkEscape, 9250);
            Check("modal Esc close swallows repeat and KeyUp without posting to preview or firing escape",
                escDown && escClosedRepeat && escUp
                && k.Reason == "modal-esc-up-suppressed"
                && postedKeys.Count == 1 && postedKeys[0].Msg == wmKeyDown
                && firedKeys.Count == 0);

            // Fresh Esc after modal closed works normally
            var freshEsc = Press(k, vkEscape, 9400);
            Release(k, vkEscape, 9450);
            Check("fresh Esc after modal close dispatches escape normally",
                freshEsc && firedKeys.Count == 1 && firedKeys[0] == "escape");

            // Same for Return closing native modal
            postedKeys.Clear();
            firedKeys.Clear();
            nativeModal = true;
            foreground = hwndModal;
            var retDown = Press(k, vkReturn, 9500);
            nativeModal = false;
            foreground = hwndPreview;
            var retClosedRepeat = Press(k, vkReturn, 9700);
            var retUp = Release(k, vkReturn, 9750);
            Check("modal Return close swallows repeat and KeyUp without posting to preview or firing enter",
                retDown && retClosedRepeat && retUp
                && k.Reason == "modal-return-up-suppressed"
                && postedKeys.Count == 1 && postedKeys[0].Msg == wmKeyDown
                && firedKeys.Count == 0);

            // Arrow/F5 in dirty edit mode clean up _guardedHeld even if TextInputActive flips true before KeyUp
            editorActive = true;
            editorDirty = true;
            textInput = false;
            var leftDown = Press(k, vkLeft, 9800);
            textInput = true; // input focused before arrow KeyUp
            var leftUp = Release(k, vkLeft, 9850);
            textInput = false;
            var leftDownAgain = Press(k, vkLeft, 9900);
            Release(k, vkLeft, 9950);
            Check("dirty edit arrow cleans up _guardedHeld even when TextInputActive flips before KeyUp",
                leftDown && leftUp && leftDownAgain
                && firedKeys.Count(x => x == "edit-guard-blocked") == 2);

            var f5Down = Press(k, vkF5, 9960);
            editorDirty = false;
            var f5Repeat = Press(k, vkF5, 9970);
            var f5Up = Release(k, vkF5, 9980);
            Check("dirty edit F5 stays swallowed on repeat and cleans up on KeyUp",
                f5Down && f5Repeat && f5Up && firedKeys.Count(x => x == "f5-blocked") == 1);
        }

        // 10. Dirty edit mode Esc while IME composing forwards Esc to cancel IME, then next Esc guards dirty edit
        ResetEnv();
        editorActive = true;
        editorDirty = true;
        textInput = true;
        textComposing = true;
        using (var k = CreateKeys())
        {
            var escComposeDown = Press(k, vkEscape, 10000);
            textComposing = false; // IME canceled composition on KeyDown
            var escComposeRepeat = Press(k, vkEscape, 10200);
            var escComposeUp = Release(k, vkEscape, 10250);
            Check("dirty edit Esc during IME composition forwards Esc to cancel IME and locks hold without edit-guard",
                escComposeDown && escComposeRepeat && escComposeUp
                && firedKeys.Count == 0
                && postedKeys.Count == 2 && postedKeys[0].Msg == wmKeyDown && postedKeys[0].Vk == vkEscape
                && postedKeys[1].Msg == wmKeyUp && postedKeys[1].Vk == vkEscape);

            // Next Esc (no longer composing) triggers edit-guard-blocked
            postedKeys.Clear();
            var escGuardDown = Press(k, vkEscape, 10400);
            Release(k, vkEscape, 10450);
            Check("second Esc after IME cancel in dirty edit triggers edit-guard-blocked",
                escGuardDown && postedKeys.Count == 0
                && firedKeys.Count == 1 && firedKeys[0] == "edit-guard-blocked");
        }

        // 11. Modal close race on Space, and modal Esc/Return close returning foreground to Explorer (ShowActivated=False)
        ResetEnv();
        nativeModal = true;
        textInput = true;
        foreground = hwndModal;
        using (var k = CreateKeys())
        {
            var modalSpaceDown = Press(k, vkSpace, 11000);
            nativeModal = false;
            textInput = false;
            foreground = hwndPreview;
            var modalSpaceRepeat = Press(k, vkSpace, 11150);
            var modalSpaceUp = Release(k, vkSpace, 11200);
            Check("modal Space close swallows repeat and suppresses KeyUp without leaking Space to QuickLook",
                modalSpaceDown && modalSpaceRepeat && modalSpaceUp
                && k.Reason == "modal-space-up-suppressed"
                && postedKeys.Count == 1 && postedKeys[0].Msg == wmKeyDown
                && firedKeys.Count == 0);

            postedKeys.Clear();
            firedKeys.Clear();
            nativeModal = true;
            foreground = hwndModal;
            Press(k, vkEscape, 11300);
            nativeModal = false;
            foreground = hwndExplorer;
            var escExplorerRepeat = Press(k, vkEscape, 11400);
            var escExplorerUp = Release(k, vkEscape, 11450);
            Check("modal Esc close restoring foreground to Explorer still swallows repeat without firing escape",
                escExplorerRepeat && escExplorerUp
                && k.Reason == "modal-esc-up-suppressed"
                && firedKeys.Count == 0);

            postedKeys.Clear();
            firedKeys.Clear();
            nativeModal = true;
            foreground = hwndModal;
            Press(k, vkReturn, 11500);
            nativeModal = false;
            foreground = hwndExplorer;
            var retExplorerRepeat = Press(k, vkReturn, 11600);
            var retExplorerUp = Release(k, vkReturn, 11650);
            Check("modal Return close restoring foreground to Explorer still swallows repeat without firing enter",
                retExplorerRepeat && retExplorerUp
                && k.Reason == "modal-return-up-suppressed"
                && firedKeys.Count == 0);
        }

        // 12. Stale TextInputActive while foreground is Explorer must not bypass dirty-edit Space or Arrow guards
        ResetEnv();
        editorActive = true;
        editorDirty = true;
        textInput = true; // stale async WebView2 focus state
        foreground = hwndExplorer;
        using (var k = CreateKeys())
        {
            var spaceBlocked = Press(k, vkSpace, 12000);
            var spaceUp = Release(k, vkSpace, 12050);
            var arrowBlocked = Press(k, vkLeft, 12100);
            var arrowUp = Release(k, vkLeft, 12150);
            Check("stale TextInputActive in Explorer does not bypass dirty-edit Space and Arrow guards",
                spaceBlocked && spaceUp && arrowBlocked && arrowUp
                && postedKeys.Count == 0
                && firedKeys.Count == 2
                && firedKeys[0] == "edit-guard-blocked" && firedKeys[1] == "edit-guard-blocked");
        }

        // 13. Zoom shortcuts (+, =, -, Numpad +/-) work in unfocused Explorer preview and respect Shift/Ctrl/text-input
        ResetEnv();
        foreground = hwndExplorer;
        using (var k = CreateKeys())
        {
            const int vkModShift = 0x10;
            const int vkModControl = 0x11;
            const int vkAdd = 0x6B;
            const int vkSubtract = 0x6D;
            const int vkOemPlus = 0xBB;
            const int vkOemMinus = 0xBD;

            var eqDown = Press(k, vkOemPlus, 13000);
            Release(k, vkOemPlus, 13020);
            physicalDown.Add(vkModShift);
            var plusDown = Press(k, vkOemPlus, 13040);
            Release(k, vkOemPlus, 13060);
            var underscoreDown = Press(k, vkOemMinus, 13080); // Shift + '-' = '_' must not be swallowed
            Release(k, vkOemMinus, 13100);
            physicalDown.Remove(vkModShift);

            var numPlus = Press(k, vkAdd, 13120);
            Release(k, vkAdd, 13140);
            var minusDown = Press(k, vkOemMinus, 13160);
            Release(k, vkOemMinus, 13180);
            var numMinus = Press(k, vkSubtract, 13200);
            Release(k, vkSubtract, 13220);

            physicalDown.Add(vkModControl);
            var ctrlPlus = Press(k, vkOemPlus, 13240);
            Release(k, vkOemPlus, 13260);
            physicalDown.Remove(vkModControl);

            textInput = true;
            var typingPlus = Press(k, vkOemPlus, 13280);
            Release(k, vkOemPlus, 13300);

            Check("unfocused Explorer preview routes +, =, -, Numpad +/- and ignores Shift+-, Ctrl+=, and text input",
                eqDown && plusDown && !underscoreDown && numPlus && minusDown && numMinus && !ctrlPlus && !typingPlus
                && string.Join(",", firedKeys) == "+,+,+,-,-",
                $"fired={string.Join(",", firedKeys)}");
        }
    }

    private static string FindRepositoryRoot()
    {
        foreach (var start in new[] { Directory.GetCurrentDirectory(), AppDomain.CurrentDomain.BaseDirectory })
        {
            var folder = new DirectoryInfo(start);
            while (folder != null)
            {
                if (Directory.Exists(Path.Combine(folder.FullName, "tests", "fixtures")))
                    return folder.FullName;
                folder = folder.Parent;
            }
        }
        throw new DirectoryNotFoundException("could not locate tests/fixtures");
    }
}
