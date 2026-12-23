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
    private async Task CheckUpdateAsync(bool force)
    {
        if (_disposed)
            return;
        try
        {
            var info = await UpdateChecker.CheckLatestAsync(force, _lifecycle.Token).ConfigureAwait(false);
            if (!_disposed)
                _ = PostToViewerMessageAsync(ViewerMessages.UpdateStatus(UpdateChecker.SerializeStatus(info)));
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            // Preview closed while checking.
        }
    }

    private async Task DownloadUpdateAsync(string body)
    {
        if (_disposed)
            return;
        if (System.Threading.Interlocked.CompareExchange(ref _updateDownloading, 1, 0) != 0)
            return;

        try
        {
            _ = body;
            var cachedState = UpdateChecker.LoadState();
            var assetUrl = cachedState.AssetUrl ?? string.Empty;
            var assetName = cachedState.AssetName ?? string.Empty;
            var fallbackUrl = cachedState.FallbackAssetUrl ?? string.Empty;
            var expectedSha = cachedState.ExpectedSha256 ?? string.Empty;
            if (string.IsNullOrWhiteSpace(assetUrl)
                || string.IsNullOrWhiteSpace(assetName)
                || !UpdateChecker.IsValidSha256(expectedSha))
            {
                throw new InvalidDataException("no verified update package is available; please check for updates again");
            }
            var downloadedPath = await UpdateChecker.DownloadPackageAsync(
                assetUrl,
                assetName,
                onProgress: (downloaded, total) =>
                {
                    if (!_disposed)
                        _ = PostToViewerMessageAsync(ViewerMessages.UpdateDownloadProgress(downloaded, total));
                },
                cancel: _lifecycle.Token,
                fallbackAssetUrl: fallbackUrl,
                expectedSha256: expectedSha).ConfigureAwait(false);

            if (_disposed)
                return;

            UpdateChecker.LaunchPackageInstaller(downloadedPath);
            _ = PostToViewerMessageAsync(ViewerMessages.UpdateDownloadResult(true, downloadedPath));
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            // Preview closed while downloading.
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or InvalidDataException
            or IOException or UnauthorizedAccessException or UriFormatException or System.ComponentModel.Win32Exception)
        {
            if (!_disposed)
                _ = PostToViewerMessageAsync(ViewerMessages.UpdateDownloadResult(false, ex.Message));
        }
        finally
        {
            System.Threading.Interlocked.Exchange(ref _updateDownloading, 0);
        }
    }

    private void IgnoreUpdateVersion(string rawVersion)
    {
        if (_disposed)
            return;
        string version;
        try
        {
            version = Uri.UnescapeDataString(rawVersion);
        }
        catch (UriFormatException)
        {
            return;
        }
        var info = UpdateChecker.IgnoreVersion(version);
        _ = PostToViewerMessageAsync(ViewerMessages.UpdateStatus(UpdateChecker.SerializeStatus(info)));
    }

    private void OpenUpdateReleaseUrl(string rawUrl)
    {
        if (_disposed)
            return;
        string url;
        try
        {
            url = Uri.UnescapeDataString(rawUrl);
        }
        catch (UriFormatException)
        {
            url = UpdateChecker.ReleasesPageUrl;
        }
        var safeUrl = UpdateChecker.IsAllowedReleasePageUrl(url) ? url : UpdateChecker.ReleasesPageUrl;
        try
        {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
            {
                FileName = safeUrl,
                UseShellExecute = true,
            });
        }
        catch
        {
            // Ignore shell launch failures.
        }
    }
}
