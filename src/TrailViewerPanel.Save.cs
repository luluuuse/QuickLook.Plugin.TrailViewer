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
    private void BeginAttachment(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        try
        {
            attachments.BeginUpload(body);
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException)
        {
            SendAttachmentFailure(attachments.CurrentBatch, attachments.CurrentIndex, ex.Message);
        }
    }

    private void AppendAttachment(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        try
        {
            attachments.AppendUpload(body);
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException or IOException)
        {
            SendAttachmentFailure(attachments.CurrentBatch, attachments.CurrentIndex, ex.Message);
        }
    }

    private async System.Threading.Tasks.Task CopyLocalAttachmentAsync(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        AttachmentResult result;
        try
        {
            result = await attachments.CopyLocalAsync(body);
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            return;
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException)
        {
            var parts = body.Split(new[] { '\t' }, 3);
            var index = parts.Length > 1 && int.TryParse(parts[1], out var parsed) ? parsed : -1;
            SendAttachmentFailure(parts.Length > 0 ? parts[0] : "", index, ex.Message);
            return;
        }
        _ = SendAttachmentResultAsync(result);
    }

    private async System.Threading.Tasks.Task ResumeAttachmentsAsync(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        try
        {
            var result = await attachments.ResumeAsync(body);
            _ = PostToViewerMessageAsync(ViewerMessages.AttachmentResume(result));
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            return;
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException)
        {
            var batch = body.Split('\t')[0];
            _ = PostToViewerMessageAsync(ViewerMessages.AttachmentResumeFailure(batch));
            Trace("attachment resume failed: " + ex.Message);
        }
    }

    private async System.Threading.Tasks.Task FinishAttachmentAsync(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        var batch = attachments.CurrentBatch;
        var index = attachments.CurrentIndex;
        var parts = body.Split(new[] { '\t' }, 4);
        if (parts.Length >= 2 && !string.IsNullOrEmpty(parts[0]) && int.TryParse(parts[1], out var parsedIndex))
        {
            batch = parts[0];
            index = parsedIndex;
        }
        AttachmentResult result;
        try
        {
            result = await attachments.CompleteUploadAsync(body);
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            return;
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException or IOException
            or UnauthorizedAccessException or NotSupportedException)
        {
            SendAttachmentFailure(batch, index, ex.Message);
            return;
        }
        _ = SendAttachmentResultAsync(result);
    }

    private async System.Threading.Tasks.Task DownloadAttachmentAsync(string body)
    {
        var attachments = _attachments;
        if (attachments == null) return;
        AttachmentResult result;
        try
        {
            result = await attachments.DownloadAsync(body);
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
            return;
        }
        catch (Exception ex) when (ex is InvalidDataException or FormatException or UriFormatException)
        {
            var parts = body.Split(new[] { '\t' }, 3);
            var index = parts.Length > 1 && int.TryParse(parts[1], out var parsed) ? parsed : -1;
            SendAttachmentFailure(parts.Length > 0 ? parts[0] : "", index, ex.Message);
            return;
        }
        await SendAttachmentResultAsync(result);
    }

    private void SendAttachmentFailure(string batch, int index, string detail)
    {
        _ = SendAttachmentResultAsync(new AttachmentResult(batch, index, false, "", detail));
    }

    private async System.Threading.Tasks.Task SendAttachmentResultAsync(AttachmentResult result)
    {
        await PostToViewerMessageAsync(ViewerMessages.AttachmentResult(result)).ConfigureAwait(false);
    }


    // The overlay arrives as base64 in pieces, because a large PNG is close to the size where one
    // postMessage starts to be unreliable. The id, sequence and count make a lost or duplicated piece visible
    // instead of publishing a plausible-looking but corrupt PNG.
    private void BeginExport(string body)
    {
        try
        {
            _overlay.Begin(body);
        }
        catch (InvalidDataException ex)
        {
            FailExport(ex.Message);
        }
    }

    private void AppendExport(string body)
    {
        try
        {
            _overlay.Append(body);
        }
        catch (Exception ex) when (ex is FormatException or InvalidDataException or IOException)
        {
            FailExport(ex.Message);
        }
    }

    /// <summary>Copies a completed transparent PNG overlay onto the Windows clipboard (preserving alpha via the PNG format).</summary>
    private async System.Threading.Tasks.Task FinishExportClipboardAsync(string body)
    {
        var tab = body.IndexOf('\t');
        var id = tab >= 0 ? body.Substring(0, tab) : body;
        var ok = false;
        try
        {
            OverlayTransferResult? picture;
            try
            {
                picture = _overlay.Complete(body);
            }
            catch (InvalidDataException ex)
            {
                Trace($"clipboard overlay failed: {ex.Message}");
                return;
            }
            if (picture == null)
                return;

            using (picture)
            {
                var pngBytes = picture.Picture.ToArray();
                if (pngBytes.Length == 0)
                    return;

                try
                {
                    await SetClipboardPngAsync(pngBytes);
                    ok = true;
                }
                catch (Exception ex) when (ex is InvalidOperationException or ExternalException or NotSupportedException or FormatException)
                {
                    Trace($"clipboard overlay write failed: {ex.Message}");
                }
            }
        }
        finally
        {
            if (!_disposed && !string.IsNullOrEmpty(id))
                _ = PostToViewerMessageAsync(ViewerMessages.OverlayClipboardResult(id, ok));
        }
    }

    private static async System.Threading.Tasks.Task SetClipboardPngAsync(
        byte[] pngBytes, int attempts = 20, int delayMilliseconds = 50)
    {
        attempts = Math.Max(1, attempts);
        var bitmap = new System.Windows.Media.Imaging.BitmapImage();
        using (var bmpStream = new MemoryStream(pngBytes, writable: false))
        {
            bitmap.BeginInit();
            bitmap.CacheOption = System.Windows.Media.Imaging.BitmapCacheOption.OnLoad;
            bitmap.StreamSource = bmpStream;
            bitmap.EndInit();
            bitmap.Freeze();
        }
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                using var pngStream = new MemoryStream(pngBytes, writable: false);
                var data = new DataObject();
                data.SetData("PNG", pngStream, false);
                data.SetImage(bitmap);
                Clipboard.SetDataObject(data, true);
                return;
            }
            catch (ExternalException) when (attempt + 1 < attempts)
            {
                await System.Threading.Tasks.Task.Delay(delayMilliseconds);
            }
        }
    }

    /// <summary>Writes the picture beside the track, or into the plugin's own folder when that one is read-only.</summary>
    private async System.Threading.Tasks.Task FinishExportAsync(string body)
    {
        OverlayTransferResult? picture;
        try
        {
            picture = _overlay.Complete(body);
        }
        catch (InvalidDataException ex)
        {
            FailExport(ex.Message);
            return;
        }
        if (picture == null)
        {
            FailExport("no active export");
            return;
        }

        string target;
        try
        {
            target = OverlayTarget(_sourcePath ?? string.Empty, picture.Name);
            await System.Threading.Tasks.Task.Run(
                () => AtomicFile.Write(target, picture.Picture), _lifecycle.Token);
        }
        catch (OperationCanceledException) when (_disposed)
        {
            return;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException)
        {
            // A network share, a locked folder, a read-only stick: the picture is kept rather than dropped.
            try
            {
                var fallback = Path.Combine(SettingHelper.LocalDataPath, "exports");
                Directory.CreateDirectory(fallback);
                target = Path.Combine(fallback, picture.Name);
                await System.Threading.Tasks.Task.Run(
                    () => AtomicFile.Write(target, picture.Picture), _lifecycle.Token);
            }
            catch (OperationCanceledException) when (_disposed)
            {
                return;
            }
            catch (Exception inner)
            {
                Trace($"export failed: {ex.Message} / {inner.Message}");
                _ = PostToViewerMessageAsync(ViewerMessages.OverlayFailed(inner.Message));
                return;
            }
        }
        finally
        {
            picture.Dispose();
        }

        Trace($"exported overlay to {target}");
        _ = PostToViewerMessageAsync(ViewerMessages.OverlayExported(target));
    }

    private void FailExport(string detail)
    {
        _overlay.Reset();
        Trace("export failed: " + detail);
        _ = PostToViewerMessageAsync(ViewerMessages.OverlayFailed(detail));
    }

    private void BeginTrackSave(string body)
    {
        try
        {
            _trackSave.Begin(body);
        }
        catch (InvalidDataException ex)
        {
            var tab = body.IndexOf('\t');
            var id = !string.IsNullOrEmpty(_trackSave.CurrentId)
                ? _trackSave.CurrentId
                : (tab > 0 ? body.Substring(0, tab) : string.Empty);
            _trackSave.Reset();
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(id, 1, "", ex.Message));
        }
    }

    private void AppendTrackSave(string body)
    {
        try
        {
            _trackSave.Append(body);
        }
        catch (Exception ex) when (ex is FormatException or InvalidDataException or IOException)
        {
            var id = _trackSave.CurrentId;
            _trackSave.Reset();
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(id, 1, "", ex.Message));
        }
    }

    private async System.Threading.Tasks.Task FinishTrackSaveAsync(string id)
    {
        TrackSavePayload? payload;
        try
        {
            payload = _trackSave.Complete(id);
        }
        catch (InvalidDataException ex)
        {
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(id, 1, "", ex.Message));
            return;
        }
        if (payload == null)
        {
            if (!string.IsNullOrEmpty(id))
                _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(id, 1, "", "no active save"));
            return;
        }

        // Yield off CoreWebView2.WebMessageReceived before pumping a modal SaveFileDialog.
        await System.Windows.Threading.Dispatcher.Yield(System.Windows.Threading.DispatcherPriority.Normal);
        if (_disposed)
            return;

        string? targetPath = null;
        var createBackup = false;
        var format = payload.Format;
        var sourceExt = !string.IsNullOrEmpty(_sourcePath) ? Path.GetExtension(_sourcePath) : string.Empty;
        var expectedExt = TrackSaveService.GetDefaultExtension(format);
        var isSameOverwritableFormat = TrackSaveService.IsOverwritableFormat(format)
            && !string.IsNullOrEmpty(_sourcePath)
            && string.Equals(sourceExt, expectedExt, StringComparison.OrdinalIgnoreCase);
        if (payload.Overwrite && isSameOverwritableFormat)
        {
            ClearApprovedSave();
            targetPath = _sourcePath;
            createBackup = true;
        }
        else if (!string.IsNullOrWhiteSpace(_approvedSavePath)
            && DateTime.UtcNow <= _approvedSaveExpiresUtc
            && string.Equals(_approvedSaveFormat, format, StringComparison.OrdinalIgnoreCase))
        {
            targetPath = _approvedSavePath;
            ClearApprovedSave();
            if (!isSameOverwritableFormat && !string.IsNullOrEmpty(_sourcePath)
                && string.Equals(targetPath, _sourcePath, StringComparison.OrdinalIgnoreCase))
            {
                _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(
                    payload.Id, 1, "", "Cannot overwrite the original file with a different format."));
                return;
            }
            createBackup = isSameOverwritableFormat && string.Equals(targetPath, _sourcePath, StringComparison.OrdinalIgnoreCase);
        }
        else
        {
            ClearApprovedSave();
            var initialDir = !string.IsNullOrEmpty(_sourcePath)
                ? (Path.GetDirectoryName(_sourcePath) ?? Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments))
                : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            var owner = Window.GetWindow(this);
            var english = !ViewerPreferences.IsChinese();
            TrackPickerDialog.SavePickResult? picked;
            using (BeginModalTextInput())
            {
                picked = TrackPickerDialog.ShowSave(
                    owner,
                    initialDir,
                    payload.FileName,
                    format,
                    english,
                    SetModalTextComposing);
            }
            if (picked == null || string.IsNullOrWhiteSpace(picked.Path))
            {
                _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(payload.Id, 2, "", "cancelled"));
                return;
            }
            if (!string.Equals(picked.Format, format, StringComparison.OrdinalIgnoreCase))
            {
                _approvedSavePath = picked.Path;
                _approvedSaveFormat = picked.Format;
                _approvedSaveExpiresUtc = DateTime.UtcNow.AddSeconds(10);
                _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(payload.Id, 3, picked.Path, picked.Format));
                return;
            }
            targetPath = picked.Path;
            if (!isSameOverwritableFormat && !string.IsNullOrEmpty(_sourcePath)
                && string.Equals(targetPath, _sourcePath, StringComparison.OrdinalIgnoreCase))
            {
                _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(
                    payload.Id, 1, "", "Cannot overwrite the original file with a different format."));
                return;
            }
            createBackup = isSameOverwritableFormat && string.Equals(targetPath, _sourcePath, StringComparison.OrdinalIgnoreCase);
        }

        try
        {
            var resolvedPath = targetPath!;
            var docDir = !string.IsNullOrEmpty(_path) ? Path.GetDirectoryName(_path) : null;
            var fileRoot = _fileRoot;
            if (string.Equals(format, "kmz", StringComparison.OrdinalIgnoreCase))
            {
                await System.Threading.Tasks.Task.Run(
                    () => KmzArchive.WriteKmzToFileAsync(
                        resolvedPath,
                        createBackup,
                        payload.Bytes,
                        docDir,
                        fileRoot,
                        payload.PackRemoteImages,
                        onProgress: (completed, total, failed) =>
                        {
                            if (!_disposed)
                            {
                                _ = PostToViewerMessageAsync(
                                    ViewerMessages.TrackSaveProgress(payload.Id, completed, total, failed));
                            }
                        },
                        cancel: _lifecycle.Token),
                    _lifecycle.Token);
            }
            else
            {
                await System.Threading.Tasks.Task.Run(
                    () => TrackSaveService.WriteWithBackup(resolvedPath, payload.Bytes, createBackup),
                    System.Threading.CancellationToken.None);
            }
            var didOverwrite = isSameOverwritableFormat && (payload.Overwrite || createBackup);
            var savedSameAsSource = !string.IsNullOrEmpty(_sourcePath)
                && string.Equals(resolvedPath, _sourcePath, StringComparison.OrdinalIgnoreCase);
            if (didOverwrite || savedSameAsSource)
            {
                SetEditorDirty(false);
            }
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(
                payload.Id, 0, resolvedPath, didOverwrite ? "overwrote" : ""));
        }
        catch (OperationCanceledException) when (_disposed || _lifecycle.IsCancellationRequested)
        {
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException or InvalidDataException)
        {
            _ = PostToViewerMessageAsync(ViewerMessages.TrackSaveResult(payload.Id, 1, "", ex.Message));
        }
    }

    private const long MaxImportTrackBytes = MaxInputBytes;
}
