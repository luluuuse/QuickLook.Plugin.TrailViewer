using System;
using System.IO;
using System.Linq;

namespace QuickLook.Plugin.TrailViewer;

/// <summary>
/// One line per previewed file in %LOCALAPPDATA%\TrailViewer\log.txt, so problems can be
/// diagnosed without a debugger. Rotated at 1 MB; never throws.
/// </summary>
internal static class Log
{
    private const long MaxBytes = 1024 * 1024;
    private static readonly object Gate = new();

    private static readonly string FilePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), PluginIdentity.Name, "log.txt");
    private static readonly string LegacyFilePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        PluginIdentity.LegacyName, "log.txt");

    internal static string FormatEvent(string level, string category, string code, string detail = "")
    {
        var safeLevel = string.IsNullOrWhiteSpace(level) ? "INFO" : level.Trim().ToUpperInvariant();
        var safeCategory = string.IsNullOrWhiteSpace(category) ? "runtime" : category.Trim();
        var safeCode = string.IsNullOrWhiteSpace(code) ? "event" : code.Trim();
        var safeDetail = string.IsNullOrWhiteSpace(detail)
            ? string.Empty
            : " " + detail.Replace('\r', ' ').Replace('\n', ' ').Trim();
        if (safeDetail.Length > 200)
            safeDetail = safeDetail.Substring(0, 200) + "...";
        return $"{safeLevel} [{safeCategory}] {safeCode}{safeDetail}";
    }

    public static void Event(string level, string category, string code, string detail = "") =>
        Write(FormatEvent(level, category, code, detail));

    internal static void UnknownViewerMessage(string message)
    {
        var tab = message.IndexOf('\t');
        var prefix = tab >= 0 ? message.Substring(0, tab) : message;
        if (prefix.Length > 48) prefix = prefix.Substring(0, 48);
        Event("WARN", "protocol", "unknown-viewer-message", $"prefix={prefix} len={message.Length}");
    }

    private static int _legacyMigrated;

    private static void EnsureLegacyMigrated()
    {
        if (System.Threading.Interlocked.Exchange(ref _legacyMigrated, 1) == 0)
            MigrateLegacyFile(LegacyFilePath, FilePath);
    }

    public static void Write(string message)
    {
        try
        {
            lock (Gate)
            {
                EnsureLegacyMigrated();
                Directory.CreateDirectory(Path.GetDirectoryName(FilePath));
                var info = new FileInfo(FilePath);
                if (info.Exists && info.Length > MaxBytes)
                {
                    File.Copy(FilePath, FilePath + ".old", true);
                    File.Delete(FilePath);
                }
                File.AppendAllText(FilePath, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {message}{Environment.NewLine}");
            }
        }
        catch
        {
            // Logging must never break a preview.
        }
    }

    internal static bool MigrateLegacyFile(string legacyFile, string currentFile)
    {
        try
        {
            if (!File.Exists(legacyFile) || File.Exists(currentFile)) return false;
            Directory.CreateDirectory(Path.GetDirectoryName(currentFile) ?? string.Empty);
            File.Move(legacyFile, currentFile);
            var legacyDirectory = Path.GetDirectoryName(legacyFile);
            if (!string.IsNullOrEmpty(legacyDirectory) && Directory.Exists(legacyDirectory)
                && !Directory.EnumerateFileSystemEntries(legacyDirectory).Any())
                Directory.Delete(legacyDirectory);
            return true;
        }
        catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
        {
            // Logging itself must never fail because an old log is locked.
            return false;
        }
    }
}
