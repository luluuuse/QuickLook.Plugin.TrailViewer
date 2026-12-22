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
internal static class TrackPickerDialog
{
    private const int DwmwaUseImmersiveDarkMode = 20;
    private const int DwmwaCaptionColor = 35;
    private const int DwmwaTextColor = 36;

    internal sealed class DialogPalette
    {
        internal SolidColorBrush Bg { get; }
        internal SolidColorBrush Surface { get; }
        internal SolidColorBrush ControlBg { get; }
        internal SolidColorBrush Border { get; }
        internal SolidColorBrush Text { get; }
        internal SolidColorBrush Muted { get; }
        internal SolidColorBrush Accent { get; }
        internal SolidColorBrush PrimaryBg { get; }
        internal SolidColorBrush PrimaryHover { get; }
        internal SolidColorBrush PrimaryText { get; }
        internal SolidColorBrush SuccessText { get; }
        internal SolidColorBrush ErrorText { get; }
        internal SolidColorBrush FolderTint { get; }
        internal SolidColorBrush SelectedRow { get; }
        internal SolidColorBrush HoverRow { get; }

        internal DialogPalette(
            SolidColorBrush bg,
            SolidColorBrush surface,
            SolidColorBrush controlBg,
            SolidColorBrush border,
            SolidColorBrush text,
            SolidColorBrush muted,
            SolidColorBrush accent,
            SolidColorBrush primaryBg,
            SolidColorBrush primaryHover,
            SolidColorBrush primaryText,
            SolidColorBrush successText,
            SolidColorBrush errorText,
            SolidColorBrush folderTint,
            SolidColorBrush selectedRow,
            SolidColorBrush hoverRow)
        {
            Bg = bg;
            Surface = surface;
            ControlBg = controlBg;
            Border = border;
            Text = text;
            Muted = muted;
            Accent = accent;
            PrimaryBg = primaryBg;
            PrimaryHover = primaryHover;
            PrimaryText = primaryText;
            SuccessText = successText;
            ErrorText = errorText;
            FolderTint = folderTint;
            SelectedRow = selectedRow;
            HoverRow = hoverRow;
        }
    }

    internal static readonly DialogPalette DarkPalette = new(
        bg: Freeze(Color.FromRgb(0x1C, 0x20, 0x26)),
        surface: Freeze(Color.FromRgb(0x23, 0x28, 0x30)),
        controlBg: Freeze(Color.FromRgb(0x2A, 0x30, 0x3A)),
        border: Freeze(Color.FromRgb(0x36, 0x40, 0x4E)),
        text: Freeze(Color.FromRgb(0xEE, 0xF2, 0xF7)),
        muted: Freeze(Color.FromRgb(0x8F, 0x9B, 0xB0)),
        accent: Freeze(Color.FromRgb(0x38, 0xBD, 0xF8)),
        primaryBg: Freeze(Color.FromRgb(0x1D, 0x6F, 0xB8)),
        primaryHover: Freeze(Color.FromRgb(0x25, 0x82, 0xD4)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x7E, 0xE7, 0x87)),
        errorText: Freeze(Color.FromRgb(0xFC, 0xA5, 0xA5)),
        folderTint: Freeze(Color.FromRgb(0xF5, 0xB8, 0x41)),
        selectedRow: Freeze(Color.FromRgb(0x1E, 0x3A, 0x5F)),
        hoverRow: Freeze(Color.FromRgb(0x2C, 0x33, 0x3F)));

    internal static readonly DialogPalette LightPalette = new(
        bg: Freeze(Color.FromRgb(0xF3, 0xF5, 0xF8)),
        surface: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        controlBg: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        border: Freeze(Color.FromRgb(0xD0, 0xD7, 0xE2)),
        text: Freeze(Color.FromRgb(0x15, 0x20, 0x2B)),
        muted: Freeze(Color.FromRgb(0x5B, 0x67, 0x78)),
        accent: Freeze(Color.FromRgb(0x1B, 0x65, 0xC4)),
        primaryBg: Freeze(Color.FromRgb(0x1B, 0x65, 0xC4)),
        primaryHover: Freeze(Color.FromRgb(0x15, 0x51, 0xA0)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x15, 0x80, 0x3D)),
        errorText: Freeze(Color.FromRgb(0xC8, 0x1E, 0x14)),
        folderTint: Freeze(Color.FromRgb(0xD9, 0x8A, 0x16)),
        selectedRow: Freeze(Color.FromRgb(0xDC, 0xEB, 0xFF)),
        hoverRow: Freeze(Color.FromRgb(0xED, 0xF2, 0xF8)));

    internal static bool IsCurrentThemeDark() =>
        ViewerPreferences.ResolveHostTheme() != QuickLook.Common.Plugin.Themes.Light;

    internal static void ApplyWindowTitleBarTheme(Window window, bool dark)
    {
        window.SourceInitialized += (_, _) =>
        {
            var hwnd = new WindowInteropHelper(window).Handle;
            if (hwnd == IntPtr.Zero) return;
            var useDark = dark ? 1 : 0;
            // Win32 COLORREF is 0x00BBGGRR.
            var captionColor = dark ? 0x0026201C : 0x00F8F5F3;
            var textColor = dark ? 0x00F7F2EE : 0x002B2015;
            try
            {
                _ = DwmSetWindowAttribute(hwnd, DwmwaUseImmersiveDarkMode, ref useDark, sizeof(int));
                _ = DwmSetWindowAttribute(hwnd, DwmwaCaptionColor, ref captionColor, sizeof(int));
                _ = DwmSetWindowAttribute(hwnd, DwmwaTextColor, ref textColor, sizeof(int));
            }
            catch
            {
                // Older Windows builds may not support DWM caption color attributes.
            }
        };
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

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

    internal static string? Show(
        Window? owner,
        string? initialDirectory,
        string? excludeFilePath,
        bool english,
        bool allowAllFormats = false,
        string? titleOverride = null,
        Action<bool>? onTextComposing = null)
    {
        var list = ShowCore(owner, initialDirectory, excludeFilePath, english, allowAllFormats, multiSelect: false, titleOverride, onTextComposing, out _);
        return list.Count > 0 ? list[0] : null;
    }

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

    internal static List<string> ShowMultiple(
        Window? owner,
        string? initialDirectory,
        string? excludeFilePath,
        bool english,
        bool allowAllFormats = true,
        string? titleOverride = null,
        Action<bool>? onTextComposing = null)
    {
        return ShowCore(owner, initialDirectory, excludeFilePath, english, allowAllFormats, multiSelect: true, titleOverride, onTextComposing, out _);
    }

    internal static MultiPickResult ShowMultipleWithRecap(
        Window? owner,
        string? initialDirectory,
        string? excludeFilePath,
        bool english,
        bool allowAllFormats = true,
        string? titleOverride = null,
        bool recapOnly = false,
        int minRecapSelect = 2,
        Action<bool>? onTextComposing = null)
    {
        var paths = ShowCore(
            owner,
            initialDirectory,
            excludeFilePath,
            english,
            allowAllFormats,
            multiSelect: true,
            titleOverride,
            onTextComposing,
            out var openRecap,
            recapOnly: recapOnly,
            minRecapSelect: Math.Max(1, minRecapSelect));
        return new MultiPickResult(paths, openRecap);
    }

    private static void AttachImeTracking(TextBox box, Action<bool>? onTextComposing)
    {
        if (onTextComposing == null) return;
        TextCompositionManager.AddPreviewTextInputStartHandler(box, (_, _) => onTextComposing(true));
        TextCompositionManager.AddPreviewTextInputUpdateHandler(box, (_, e) =>
            onTextComposing(!string.IsNullOrEmpty(e.TextComposition?.CompositionText)));
        TextCompositionManager.AddPreviewTextInputHandler(box, (_, _) => onTextComposing(false));
        box.LostKeyboardFocus += (_, _) => onTextComposing(false);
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

    internal static SavePickResult? ShowSave(
        Window? owner,
        string? initialDirectory,
        string defaultFileName,
        string initialFormat,
        bool english,
        Action<bool>? onTextComposing = null)
    {
        var startDir = ResolveInitialDirectory(initialDirectory);
        var selectedOption = SaveFormatOptions.FirstOrDefault(o =>
            string.Equals(o.Id, initialFormat, StringComparison.OrdinalIgnoreCase)) ?? SaveFormatOptions[0];
        var selectedFormat = selectedOption.Id;
        var normExt = selectedOption.Extension;
        var currentDir = startDir;
        var allEntries = new List<PickerEntry>();
        var syncingRoots = false;
        var isDark = IsCurrentThemeDark();
        var palette = isDark ? DarkPalette : LightPalette;
        string? pendingOverwritePath = null;
        SavePickResult? result = null;
        var isComposing = false;

        void NotifyComposing(bool composing)
        {
            isComposing = composing;
            onTextComposing?.Invoke(composing);
        }

        var dialog = new Window
        {
            Owner = owner,
            Title = english ? "TrailViewer · Save track" : "TrailViewer · 保存轨迹",
            Width = 660,
            Height = 480,
            MinWidth = 540,
            MinHeight = 380,
            Background = palette.Bg,
            Foreground = palette.Text,
            WindowStartupLocation = owner == null
                ? WindowStartupLocation.CenterScreen
                : WindowStartupLocation.CenterOwner,
            ShowInTaskbar = false,
            ResizeMode = ResizeMode.CanResize,
        };
        ApplyWindowTitleBarTheme(dialog, isDark);

        var rootGrid = new Grid { Margin = new Thickness(16) };
        rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        rootGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        // Row 0: Navigation bar (Up + Quick location + Path + New folder)
        var navGrid = new Grid { Margin = new Thickness(0, 0, 0, 10) };
        navGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        navGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(116) });
        navGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        navGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var upBtn = CreateButton(english ? "↑ Up" : "↑ 上级", primary: false, palette);
        upBtn.Margin = new Thickness(0, 0, 8, 0);
        Grid.SetColumn(upBtn, 0);

        var rootCombo = new ComboBox
        {
            MinHeight = 30,
            Padding = new Thickness(8, 4, 8, 4),
            Margin = new Thickness(0, 0, 8, 0),
            VerticalAlignment = VerticalAlignment.Center,
            VerticalContentAlignment = VerticalAlignment.Center,
            Background = palette.ControlBg,
            Foreground = palette.Text,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
            Cursor = Cursors.Hand,
            Template = CreateComboBoxTemplate(palette),
            ItemContainerStyle = CreateComboBoxItemStyle(palette),
        };
        foreach (var loc in BuildQuickLocations(startDir, english))
            rootCombo.Items.Add(loc);
        Grid.SetColumn(rootCombo, 1);

        var pathBox = new TextBox
        {
            MinHeight = 30,
            IsReadOnly = true,
            VerticalAlignment = VerticalAlignment.Center,
            VerticalContentAlignment = VerticalAlignment.Center,
            Padding = new Thickness(8, 4, 8, 4),
            Margin = new Thickness(0, 0, 8, 0),
            Background = palette.Surface,
            Foreground = palette.Muted,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
        };
        Grid.SetColumn(pathBox, 2);

        var newFolderBtn = CreateButton(english ? "+ New folder" : "+ 新建文件夹", primary: false, palette);
        Grid.SetColumn(newFolderBtn, 3);

        navGrid.Children.Add(upBtn);
        navGrid.Children.Add(rootCombo);
        navGrid.Children.Add(pathBox);
        navGrid.Children.Add(newFolderBtn);
        Grid.SetRow(navGrid, 0);
        rootGrid.Children.Add(navGrid);

        // Row 1: Inline new folder bar (collapsed by default)
        var newFolderBar = new Grid
        {
            Margin = new Thickness(0, 0, 0, 10),
            Visibility = Visibility.Collapsed,
        };
        newFolderBar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        newFolderBar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        newFolderBar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var newFolderBox = new TextBox
        {
            MinHeight = 30,
            VerticalContentAlignment = VerticalAlignment.Center,
            Padding = new Thickness(8, 4, 8, 4),
            Margin = new Thickness(0, 0, 8, 0),
            Background = palette.ControlBg,
            Foreground = palette.Text,
            CaretBrush = palette.Accent,
            BorderBrush = palette.Accent,
            BorderThickness = new Thickness(1),
        };
        AttachImeTracking(newFolderBox, NotifyComposing);
        Grid.SetColumn(newFolderBox, 0);

        var createFolderBtn = CreateButton(english ? "Create" : "创建", primary: true, palette);
        createFolderBtn.Margin = new Thickness(0, 0, 8, 0);
        Grid.SetColumn(createFolderBtn, 1);

        var cancelFolderBtn = CreateButton(english ? "Cancel" : "取消", primary: false, palette);
        Grid.SetColumn(cancelFolderBtn, 2);

        newFolderBar.Children.Add(newFolderBox);
        newFolderBar.Children.Add(createFolderBtn);
        newFolderBar.Children.Add(cancelFolderBtn);
        Grid.SetRow(newFolderBar, 1);
        rootGrid.Children.Add(newFolderBar);

        // Row 2: Directory & track file list
        var listBorder = new Border
        {
            Background = palette.Surface,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(6),
            Padding = new Thickness(4),
        };
        var listBox = new ListBox
        {
            Background = Brushes.Transparent,
            BorderThickness = new Thickness(0),
            Foreground = palette.Text,
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
            SelectionMode = SelectionMode.Single,
            ItemContainerStyle = CreateListItemStyle(palette),
        };
        listBox.Resources[SystemColors.HighlightBrushKey] = palette.SelectedRow;
        listBox.Resources[SystemColors.InactiveSelectionHighlightBrushKey] = palette.SelectedRow;
        listBox.Resources[SystemColors.HighlightTextBrushKey] = palette.Text;
        listBox.Resources[SystemColors.InactiveSelectionHighlightTextBrushKey] = palette.Text;
        ApplyModernScrollBarStyle(dialog, isDark);
        ScrollViewer.SetHorizontalScrollBarVisibility(listBox, ScrollBarVisibility.Disabled);

        var emptyLabel = new TextBlock
        {
            Text = english ? "This folder has no subfolders or track files" : "当前目录暂无子文件夹或轨迹文件",
            Foreground = palette.Muted,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            Visibility = Visibility.Collapsed,
        };
        var listHost = new Grid();
        listHost.Children.Add(listBox);
        listHost.Children.Add(emptyLabel);
        listBorder.Child = listHost;
        Grid.SetRow(listBorder, 2);
        rootGrid.Children.Add(listBorder);

        // Row 3: File name input + format badge
        var nameGrid = new Grid { Margin = new Thickness(0, 10, 0, 0) };
        nameGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        nameGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        nameGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var nameLabel = new TextBlock
        {
            Text = english ? "File name" : "文件名",
            Foreground = palette.Text,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(0, 0, 10, 0),
            FontSize = 13,
        };
        Grid.SetColumn(nameLabel, 0);

        var initialName = Path.GetFileName(defaultFileName ?? string.Empty);
        if (string.IsNullOrWhiteSpace(initialName))
            initialName = "track" + normExt;
        var initialStem = initialName.EndsWith(normExt, StringComparison.OrdinalIgnoreCase)
            ? initialName.Substring(0, initialName.Length - normExt.Length)
            : Path.GetFileNameWithoutExtension(initialName);
        if (string.IsNullOrWhiteSpace(initialStem))
            initialStem = "track";

        var fileNameBox = new TextBox
        {
            Text = initialStem,
            MinHeight = 32,
            VerticalContentAlignment = VerticalAlignment.Center,
            Padding = new Thickness(10, 4, 10, 4),
            Background = palette.ControlBg,
            Foreground = palette.Text,
            CaretBrush = palette.Accent,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
            FontSize = 13,
        };
        AttachImeTracking(fileNameBox, NotifyComposing);
        Grid.SetColumn(fileNameBox, 1);

        var formatCombo = new ComboBox
        {
            MinHeight = 32,
            Width = 136,
            Margin = new Thickness(8, 0, 0, 0),
            VerticalAlignment = VerticalAlignment.Center,
            VerticalContentAlignment = VerticalAlignment.Center,
            Background = palette.ControlBg,
            Foreground = palette.Text,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
            Cursor = Cursors.Hand,
            Template = CreateComboBoxTemplate(palette),
            ItemContainerStyle = CreateComboBoxItemStyle(palette),
        };
        foreach (var opt in SaveFormatOptions)
            formatCombo.Items.Add(opt);
        formatCombo.SelectedItem = selectedOption;
        Grid.SetColumn(formatCombo, 2);

        nameGrid.Children.Add(nameLabel);
        nameGrid.Children.Add(fileNameBox);
        nameGrid.Children.Add(formatCombo);
        Grid.SetRow(nameGrid, 3);
        rootGrid.Children.Add(nameGrid);

        // Row 4: Footer (Status + Cancel + Save)
        var footerGrid = new Grid { Margin = new Thickness(0, 10, 0, 0) };
        footerGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        footerGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var statusLabel = new TextBlock
        {
            Foreground = palette.Muted,
            VerticalAlignment = VerticalAlignment.Center,
            TextTrimming = TextTrimming.CharacterEllipsis,
            Margin = new Thickness(0, 0, 12, 0),
        };
        Grid.SetColumn(statusLabel, 0);

        var buttonPanel = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            HorizontalAlignment = HorizontalAlignment.Right,
        };
        var cancelBtn = CreateButton(english ? "Cancel" : "取消", primary: false, palette);
        var saveBtn = CreateButton(english ? "Save" : "保存", primary: true, palette);
        saveBtn.Margin = new Thickness(8, 0, 0, 0);
        buttonPanel.Children.Add(cancelBtn);
        buttonPanel.Children.Add(saveBtn);
        Grid.SetColumn(buttonPanel, 1);

        footerGrid.Children.Add(statusLabel);
        footerGrid.Children.Add(buttonPanel);
        Grid.SetRow(footerGrid, 4);
        rootGrid.Children.Add(footerGrid);

        dialog.Content = rootGrid;
        rootGrid.Opacity = 0;

        string? ResolveTargetPath(out string? error)
        {
            error = null;
            var raw = (fileNameBox.Text ?? string.Empty).Trim();
            if (string.IsNullOrEmpty(raw))
            {
                error = english ? "Enter a file name." : "请输入文件名。";
                return null;
            }
            if (raw.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0
                || raw == "." || raw == "..")
            {
                error = english
                    ? "File name contains invalid characters."
                    : "文件名包含无效字符。";
                return null;
            }
            var finalName = raw.EndsWith(normExt, StringComparison.OrdinalIgnoreCase)
                ? raw
                : raw + normExt;
            try
            {
                return Path.GetFullPath(Path.Combine(currentDir, finalName));
            }
            catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
            {
                error = english ? "Invalid target path." : "保存路径无效。";
                return null;
            }
        }

        void ResetOverwriteState()
        {
            if (pendingOverwritePath != null)
            {
                pendingOverwritePath = null;
                saveBtn.Content = english ? "Save" : "保存";
            }
        }

        void UpdateDefaultStatus()
        {
            ResetOverwriteState();
            var folderCount = allEntries.Count(e => e.IsDirectory);
            var fileCount = allEntries.Count - folderCount;
            statusLabel.Text = english
                ? $"{folderCount} folder(s) · {fileCount} track file(s)"
                : $"{folderCount} 个文件夹 · {fileCount} 个轨迹文件";
            statusLabel.Foreground = palette.Muted;
        }

        void LoadDirectory(string dir)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir))
                return;

            currentDir = dir;
            pathBox.Text = currentDir;
            pathBox.ToolTip = currentDir;
            upBtn.IsEnabled = Directory.GetParent(currentDir) != null;

            syncingRoots = true;
            try
            {
                var matched = false;
                for (var i = 0; i < rootCombo.Items.Count; i++)
                {
                    if (rootCombo.Items[i] is QuickLocation loc
                        && string.Equals(loc.Path.TrimEnd('\\'), currentDir.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
                    {
                        rootCombo.SelectedIndex = i;
                        matched = true;
                        break;
                    }
                }
                if (!matched)
                {
                    var driveRoot = Path.GetPathRoot(currentDir) ?? string.Empty;
                    for (var i = 0; i < rootCombo.Items.Count; i++)
                    {
                        if (rootCombo.Items[i] is QuickLocation loc
                            && string.Equals(loc.Path, driveRoot, StringComparison.OrdinalIgnoreCase))
                        {
                            rootCombo.SelectedIndex = i;
                            break;
                        }
                    }
                }
            }
            finally
            {
                syncingRoots = false;
            }

            allEntries = ReadDirectoryEntries(currentDir, string.Empty, english, allowAllFormats: true);
            listBox.Items.Clear();
            foreach (var entry in allEntries)
                listBox.Items.Add(BuildListItem(entry, palette));
            emptyLabel.Visibility = allEntries.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            UpdateDefaultStatus();
        }

        void TryCommitSave()
        {
            var candidate = ResolveTargetPath(out var error);
            if (candidate == null)
            {
                ResetOverwriteState();
                statusLabel.Text = error ?? string.Empty;
                statusLabel.Foreground = palette.ErrorText;
                fileNameBox.Focus();
                return;
            }

            if (File.Exists(candidate)
                && !string.Equals(pendingOverwritePath, candidate, StringComparison.OrdinalIgnoreCase))
            {
                pendingOverwritePath = candidate;
                saveBtn.Content = english ? "Overwrite" : "确认覆盖";
                statusLabel.Text = english
                    ? $"\"{Path.GetFileName(candidate)}\" already exists — click Overwrite to replace."
                    : $"「{Path.GetFileName(candidate)}」已存在，再次点击「确认覆盖」将替换原文件。";
                statusLabel.Foreground = palette.ErrorText;
                return;
            }

            result = new SavePickResult(candidate, selectedFormat);
            dialog.DialogResult = true;
        }

        void CloseNewFolderBar()
        {
            newFolderBar.Visibility = Visibility.Collapsed;
            newFolderBox.Text = string.Empty;
            NotifyComposing(false);
            fileNameBox.Focus();
        }

        void CommitNewFolder()
        {
            var name = (newFolderBox.Text ?? string.Empty).Trim();
            if (string.IsNullOrEmpty(name) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name == "." || name == "..")
            {
                statusLabel.Text = english ? "Enter a valid folder name." : "请输入有效的文件夹名称。";
                statusLabel.Foreground = palette.ErrorText;
                newFolderBox.Focus();
                return;
            }
            try
            {
                var created = Path.Combine(currentDir, name);
                Directory.CreateDirectory(created);
                CloseNewFolderBar();
                LoadDirectory(created);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
            {
                statusLabel.Text = (english ? "Could not create folder: " : "创建文件夹失败：") + ex.Message;
                statusLabel.Foreground = palette.ErrorText;
            }
        }

        upBtn.Click += (_, _) =>
        {
            var parent = Directory.GetParent(currentDir);
            if (parent != null)
                LoadDirectory(parent.FullName);
        };

        rootCombo.SelectionChanged += (_, _) =>
        {
            if (syncingRoots) return;
            if (rootCombo.SelectedItem is QuickLocation loc && Directory.Exists(loc.Path))
                LoadDirectory(loc.Path);
        };

        newFolderBtn.Click += (_, _) =>
        {
            newFolderBar.Visibility = Visibility.Visible;
            newFolderBox.Text = english ? "New folder" : "新建文件夹";
            newFolderBox.Focus();
            newFolderBox.SelectAll();
        };
        createFolderBtn.Click += (_, _) => CommitNewFolder();
        cancelFolderBtn.Click += (_, _) => CloseNewFolderBar();
        newFolderBox.PreviewKeyDown += (_, e) =>
        {
            if (isComposing) return;
            if (e.Key == Key.Enter)
            {
                e.Handled = true;
                CommitNewFolder();
            }
            else if (e.Key == Key.Escape)
            {
                e.Handled = true;
                CloseNewFolderBar();
            }
        };

        formatCombo.SelectionChanged += (_, _) =>
        {
            if (formatCombo.SelectedItem is not SaveFormatOption opt) return;
            var prevExt = normExt;
            var currentText = (fileNameBox.Text ?? string.Empty).Trim();
            if (!string.IsNullOrEmpty(currentText))
            {
                if (!string.IsNullOrEmpty(prevExt) && currentText.EndsWith(prevExt, StringComparison.OrdinalIgnoreCase))
                {
                    fileNameBox.Text = currentText.Substring(0, currentText.Length - prevExt.Length);
                }
                else
                {
                    foreach (var known in SaveFormatOptions)
                    {
                        if (currentText.EndsWith(known.Extension, StringComparison.OrdinalIgnoreCase))
                        {
                            fileNameBox.Text = currentText.Substring(0, currentText.Length - known.Extension.Length);
                            break;
                        }
                    }
                }
            }
            selectedFormat = opt.Id;
            normExt = opt.Extension;
            UpdateDefaultStatus();
        };

        fileNameBox.TextChanged += (_, _) =>
        {
            if (pendingOverwritePath != null || statusLabel.Foreground == palette.ErrorText)
                UpdateDefaultStatus();
        };
        fileNameBox.PreviewKeyDown += (_, e) =>
        {
            if (isComposing) return;
            if (e.Key == Key.Enter)
            {
                e.Handled = true;
                TryCommitSave();
            }
        };

        listBox.SelectionChanged += (_, _) =>
        {
            var entry = (listBox.SelectedItem as ListBoxItem)?.Tag as PickerEntry;
            if (entry != null && !entry.IsDirectory)
            {
                var stem = entry.Name.EndsWith(normExt, StringComparison.OrdinalIgnoreCase)
                    ? entry.Name.Substring(0, entry.Name.Length - normExt.Length)
                    : Path.GetFileNameWithoutExtension(entry.Name);
                if (!string.IsNullOrWhiteSpace(stem))
                    fileNameBox.Text = stem;
            }
        };

        listBox.MouseDoubleClick += (_, e) =>
        {
            if (e.ChangedButton != MouseButton.Left) return;
            var hit = e.OriginalSource as DependencyObject;
            ListBoxItem? hitItem = null;
            while (hit != null)
            {
                if (hit is ListBoxItem item)
                {
                    hitItem = item;
                    break;
                }
                hit = VisualTreeHelper.GetParent(hit);
            }
            if (hitItem?.Tag is not PickerEntry entry) return;
            if (entry.IsDirectory)
            {
                LoadDirectory(entry.FullPath);
                return;
            }
            TryCommitSave();
        };

        dialog.PreviewKeyDown += (_, e) =>
        {
            if (isComposing) return;
            if (e.Key == Key.Escape)
            {
                if (rootCombo.IsDropDownOpen || formatCombo.IsDropDownOpen)
                {
                    e.Handled = true;
                    rootCombo.IsDropDownOpen = false;
                    formatCombo.IsDropDownOpen = false;
                    return;
                }
                e.Handled = true;
                if (newFolderBar.Visibility == Visibility.Visible)
                    CloseNewFolderBar();
                else
                    dialog.DialogResult = false;
            }
        };

        cancelBtn.Click += (_, _) => dialog.DialogResult = false;
        saveBtn.Click += (_, _) => TryCommitSave();

        dialog.Loaded += (_, _) =>
        {
            var fade = new DoubleAnimation(0, 1, new Duration(TimeSpan.FromMilliseconds(150)))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            };
            rootGrid.BeginAnimation(UIElement.OpacityProperty, fade);
            fileNameBox.Focus();
            fileNameBox.SelectAll();
        };
        dialog.Closed += (_, _) => NotifyComposing(false);

        LoadDirectory(startDir);
        return dialog.ShowDialog() == true ? result : null;
    }

    private static List<string> ShowCore(
        Window? owner,
        string? initialDirectory,
        string? excludeFilePath,
        bool english,
        bool allowAllFormats,
        bool multiSelect,
        string? titleOverride,
        Action<bool>? onTextComposing,
        out bool openRecap,
        bool recapOnly = false,
        int minRecapSelect = 2)
    {
        openRecap = false;
        var wantsRecap = recapOnly;
        var minRecap = Math.Max(1, minRecapSelect);
        var startDir = ResolveInitialDirectory(initialDirectory);
        var excludeFull = !string.IsNullOrEmpty(excludeFilePath)
            ? SafeFullPath(excludeFilePath!)
            : string.Empty;

        var selectedFilePaths = new List<string>();
        var currentDir = startDir;
        var allEntries = new List<PickerEntry>();
        var syncingRoots = false;
        var isDark = IsCurrentThemeDark();
        var palette = isDark ? DarkPalette : LightPalette;

        var dialog = new Window
        {
            Owner = owner,
            Title = !string.IsNullOrWhiteSpace(titleOverride)
                ? titleOverride
                : (english ? "TrailViewer · Select track to append" : "TrailViewer · 选择要拼接的轨迹文件"),
            Width = 640,
            Height = 440,
            MinWidth = 520,
            MinHeight = 340,
            Background = palette.Bg,
            Foreground = palette.Text,
            WindowStartupLocation = owner == null
                ? WindowStartupLocation.CenterScreen
                : WindowStartupLocation.CenterOwner,
            ShowInTaskbar = false,
            ResizeMode = ResizeMode.CanResize,
        };
        ApplyWindowTitleBarTheme(dialog, isDark);

        var rootGrid = new Grid { Margin = new Thickness(16) };
        rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        rootGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        // Row 0: Navigation bar (Up button + Quick location picker + Path display + Filter input)
        var navGrid = new Grid { Margin = new Thickness(0, 0, 0, 10) };
        navGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        navGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(116) });
        navGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        navGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(148) });

        var upBtn = CreateButton(english ? "↑ Up" : "↑ 上级", primary: false, palette);
        upBtn.Margin = new Thickness(0, 0, 8, 0);
        Grid.SetColumn(upBtn, 0);

        var rootCombo = new ComboBox
        {
            MinHeight = 30,
            Padding = new Thickness(8, 4, 8, 4),
            Margin = new Thickness(0, 0, 8, 0),
            VerticalAlignment = VerticalAlignment.Center,
            VerticalContentAlignment = VerticalAlignment.Center,
            Background = palette.ControlBg,
            Foreground = palette.Text,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
            Cursor = Cursors.Hand,
            Template = CreateComboBoxTemplate(palette),
            ItemContainerStyle = CreateComboBoxItemStyle(palette),
        };
        foreach (var loc in BuildQuickLocations(startDir, english))
            rootCombo.Items.Add(loc);
        Grid.SetColumn(rootCombo, 1);

        var pathBox = new TextBox
        {
            MinHeight = 30,
            IsReadOnly = true,
            VerticalAlignment = VerticalAlignment.Center,
            VerticalContentAlignment = VerticalAlignment.Center,
            Padding = new Thickness(8, 4, 8, 4),
            Margin = new Thickness(0, 0, 8, 0),
            Background = palette.Surface,
            Foreground = palette.Muted,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
        };
        Grid.SetColumn(pathBox, 2);

        var filterGrid = new Grid { VerticalAlignment = VerticalAlignment.Center };
        var filterBox = new TextBox
        {
            MinHeight = 30,
            VerticalContentAlignment = VerticalAlignment.Center,
            Padding = new Thickness(8, 4, 8, 4),
            Background = palette.ControlBg,
            Foreground = palette.Text,
            CaretBrush = palette.Accent,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
        };
        var isComposing = false;
        void SetComposing(bool composing)
        {
            isComposing = composing;
            onTextComposing?.Invoke(composing);
        }
        AttachImeTracking(filterBox, SetComposing);
        var filterPlaceholder = new TextBlock
        {
            Text = english ? "Filter name…" : "筛选文件名…",
            Foreground = palette.Muted,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(10, 0, 8, 0),
            IsHitTestVisible = false,
        };
        filterGrid.Children.Add(filterBox);
        filterGrid.Children.Add(filterPlaceholder);
        Grid.SetColumn(filterGrid, 3);

        navGrid.Children.Add(upBtn);
        navGrid.Children.Add(rootCombo);
        navGrid.Children.Add(pathBox);
        navGrid.Children.Add(filterGrid);
        Grid.SetRow(navGrid, 0);
        rootGrid.Children.Add(navGrid);

        // Row 1: File & folder list
        var listBorder = new Border
        {
            Background = palette.Surface,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(6),
            Padding = new Thickness(4),
        };
        var listBox = new ListBox
        {
            Background = Brushes.Transparent,
            BorderThickness = new Thickness(0),
            Foreground = palette.Text,
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
            SelectionMode = multiSelect ? SelectionMode.Extended : SelectionMode.Single,
            ItemContainerStyle = CreateListItemStyle(palette),
        };
        listBox.Resources[SystemColors.HighlightBrushKey] = palette.SelectedRow;
        listBox.Resources[SystemColors.InactiveSelectionHighlightBrushKey] = palette.SelectedRow;
        listBox.Resources[SystemColors.HighlightTextBrushKey] = palette.Text;
        listBox.Resources[SystemColors.InactiveSelectionHighlightTextBrushKey] = palette.Text;
        ApplyModernScrollBarStyle(dialog, isDark);
        ScrollViewer.SetHorizontalScrollBarVisibility(listBox, ScrollBarVisibility.Disabled);

        var emptyLabel = new TextBlock
        {
            Text = allowAllFormats
                ? (english ? "No track files in this folder" : "当前目录无支持的轨迹文件")
                : (english ? "No GPX or KML files in this folder" : "当前目录无 GPX / KML 文件"),
            Foreground = palette.Muted,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            Visibility = Visibility.Collapsed,
        };
        var listHost = new Grid();
        listHost.Children.Add(listBox);
        listHost.Children.Add(emptyLabel);
        listBorder.Child = listHost;
        Grid.SetRow(listBorder, 1);
        rootGrid.Children.Add(listBorder);

        // Row 2: Footer (Status + Cancel + Confirm)
        var footerGrid = new Grid { Margin = new Thickness(0, 10, 0, 0) };
        footerGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        footerGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var statusLabel = new TextBlock
        {
            Foreground = palette.Muted,
            VerticalAlignment = VerticalAlignment.Center,
            TextTrimming = TextTrimming.CharacterEllipsis,
            Margin = new Thickness(0, 0, 12, 0),
        };
        Grid.SetColumn(statusLabel, 0);

        var buttonPanel = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            HorizontalAlignment = HorizontalAlignment.Right,
        };
        var cancelBtn = CreateButton(english ? "Cancel" : "取消", primary: false, palette);
        Button? recapBtn = null;
        if (multiSelect && !recapOnly)
        {
            recapBtn = CreateButton(english ? "✦ Year Recap" : "✦ 年度回顾", primary: false, palette);
            recapBtn.Margin = new Thickness(8, 0, 0, 0);
            recapBtn.IsEnabled = false;
            recapBtn.ToolTip = english
                ? $"Select at least {minRecap} track(s) to generate Annual Trail Recap"
                : $"至少选择 {minRecap} 条轨迹即可直接生成年度回顾";
        }
        var confirmBtn = CreateButton(
            multiSelect
                ? (recapOnly
                    ? (english ? "✦ Generate Recap" : "✦ 生成年度回顾")
                    : (english ? "Overlay selected" : "叠入已选"))
                : (english ? "Append selected" : "选择拼接"),
            primary: true,
            palette);
        confirmBtn.Margin = new Thickness(8, 0, 0, 0);
        confirmBtn.IsEnabled = false;
        buttonPanel.Children.Add(cancelBtn);
        if (recapBtn != null)
            buttonPanel.Children.Add(recapBtn);
        buttonPanel.Children.Add(confirmBtn);
        Grid.SetColumn(buttonPanel, 1);

        footerGrid.Children.Add(statusLabel);
        footerGrid.Children.Add(buttonPanel);
        Grid.SetRow(footerGrid, 2);
        rootGrid.Children.Add(footerGrid);

        dialog.Content = rootGrid;
        rootGrid.Opacity = 0;
        dialog.Loaded += (_, _) =>
        {
            var fade = new DoubleAnimation(0, 1, new Duration(TimeSpan.FromMilliseconds(150)))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            };
            rootGrid.BeginAnimation(UIElement.OpacityProperty, fade);
        };

        List<PickerEntry> SelectedFileEntries()
        {
            var result = new List<PickerEntry>();
            foreach (var obj in listBox.SelectedItems)
            {
                if (obj is ListBoxItem item && item.Tag is PickerEntry entry && !entry.IsDirectory)
                    result.Add(entry);
            }
            return result;
        }

        void UpdateSelectionState()
        {
            var pickedFiles = SelectedFileEntries();
            var enoughForRecap = pickedFiles.Count >= minRecap;
            if (recapBtn != null)
            {
                recapBtn.IsEnabled = enoughForRecap;
                recapBtn.Content = enoughForRecap
                    ? (english ? $"✦ Recap ({pickedFiles.Count})" : $"✦ 年度回顾 ({pickedFiles.Count})")
                    : (english ? "✦ Year Recap" : "✦ 年度回顾");
            }
            if (pickedFiles.Count > 0)
            {
                confirmBtn.IsEnabled = recapOnly ? enoughForRecap : true;
                if (multiSelect)
                {
                    long totalBytes = 0;
                    foreach (var entry in pickedFiles)
                        totalBytes += entry.SizeBytes;
                    var totalSizeText = FormatBytes(totalBytes);
                    if (recapOnly)
                    {
                        confirmBtn.Content = enoughForRecap
                            ? (english ? $"✦ Generate Recap ({pickedFiles.Count})" : $"✦ 生成年度回顾 ({pickedFiles.Count})")
                            : (english ? $"✦ Select {minRecap - pickedFiles.Count} more" : $"✦ 还需选 {minRecap - pickedFiles.Count} 条");
                    }
                    else
                    {
                        confirmBtn.Content = english
                            ? $"Overlay ({pickedFiles.Count})"
                            : $"叠入已选 ({pickedFiles.Count})";
                    }
                    statusLabel.Text = pickedFiles.Count == 1
                        ? (english
                            ? $"Selected: {pickedFiles[0].Name} ({totalSizeText})"
                            : $"已选：{pickedFiles[0].Name}（{totalSizeText}）")
                        : (english
                            ? $"Selected {pickedFiles.Count} tracks · {totalSizeText} total (Ctrl/Shift multi-select, Ctrl+A all)"
                            : $"已选 {pickedFiles.Count} 条轨迹 · 共 {totalSizeText}（Ctrl / Shift 多选，Ctrl+A 全选）");
                }
                else
                {
                    statusLabel.Text = (english ? "Selected: " : "已选：") + pickedFiles[0].Name;
                }
                statusLabel.Foreground = palette.Text;
            }
            else
            {
                confirmBtn.IsEnabled = false;
                if (multiSelect)
                {
                    confirmBtn.Content = recapOnly
                        ? (english ? "✦ Generate Recap" : "✦ 生成年度回顾")
                        : (english ? "Overlay selected" : "叠入已选");
                }
                var fileCount = allEntries.Count(e => !e.IsDirectory);
                statusLabel.Text = multiSelect
                    ? (english
                        ? $"{fileCount} track file(s) · Ctrl/Shift multi-select, Ctrl+A all"
                        : $"共 {fileCount} 个轨迹文件 · 按住 Ctrl / Shift 多选，Ctrl+A 全选")
                    : (english
                        ? $"{fileCount} track file(s) in folder"
                        : $"当前目录共 {fileCount} 个可拼接轨迹文件");
                statusLabel.Foreground = palette.Muted;
            }
        }

        void RenderFilteredList()
        {
            var query = (filterBox.Text ?? string.Empty).Trim();
            filterPlaceholder.Visibility = query.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
            listBox.Items.Clear();

            var filtered = string.IsNullOrEmpty(query)
                ? allEntries
                : allEntries.Where(e => e.Name.IndexOf(query, StringComparison.OrdinalIgnoreCase) >= 0).ToList();

            foreach (var entry in filtered)
            {
                listBox.Items.Add(BuildListItem(entry, palette));
            }
            emptyLabel.Visibility = filtered.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            UpdateSelectionState();
        }

        void LoadDirectory(string dir)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir))
                return;

            currentDir = dir;
            pathBox.Text = currentDir;
            pathBox.ToolTip = currentDir;
            upBtn.IsEnabled = Directory.GetParent(currentDir) != null;

            syncingRoots = true;
            try
            {
                var matched = false;
                for (var i = 0; i < rootCombo.Items.Count; i++)
                {
                    if (rootCombo.Items[i] is QuickLocation loc
                        && string.Equals(
                            loc.Path.TrimEnd('\\'),
                            currentDir.TrimEnd('\\'),
                            StringComparison.OrdinalIgnoreCase))
                    {
                        rootCombo.SelectedIndex = i;
                        matched = true;
                        break;
                    }
                }
                if (!matched)
                {
                    var driveRoot = Path.GetPathRoot(currentDir) ?? string.Empty;
                    for (var i = 0; i < rootCombo.Items.Count; i++)
                    {
                        if (rootCombo.Items[i] is QuickLocation loc
                            && string.Equals(loc.Path, driveRoot, StringComparison.OrdinalIgnoreCase))
                        {
                            rootCombo.SelectedIndex = i;
                            break;
                        }
                    }
                }
            }
            finally
            {
                syncingRoots = false;
            }

            allEntries = ReadDirectoryEntries(currentDir, excludeFull, english, allowAllFormats);
            RenderFilteredList();
        }

        void CommitSelection()
        {
            var pickedFiles = SelectedFileEntries();
            if (pickedFiles.Count > 0)
            {
                selectedFilePaths.Clear();
                foreach (var f in pickedFiles)
                    selectedFilePaths.Add(f.FullPath);
                dialog.DialogResult = true;
                return;
            }
            var entry = (listBox.SelectedItem as ListBoxItem)?.Tag as PickerEntry;
            if (entry != null && entry.IsDirectory)
            {
                filterBox.Text = string.Empty;
                LoadDirectory(entry.FullPath);
            }
        }

        upBtn.Click += (_, _) =>
        {
            var parent = Directory.GetParent(currentDir);
            if (parent != null)
            {
                filterBox.Text = string.Empty;
                LoadDirectory(parent.FullName);
            }
        };

        rootCombo.SelectionChanged += (_, _) =>
        {
            if (syncingRoots) return;
            if (rootCombo.SelectedItem is QuickLocation loc && Directory.Exists(loc.Path))
            {
                filterBox.Text = string.Empty;
                LoadDirectory(loc.Path);
            }
        };

        filterBox.TextChanged += (_, _) => RenderFilteredList();
        listBox.SelectionChanged += (_, _) => UpdateSelectionState();
        listBox.MouseDoubleClick += (_, e) =>
        {
            if (e.ChangedButton != MouseButton.Left)
                return;
            var hit = e.OriginalSource as DependencyObject;
            ListBoxItem? hitItem = null;
            while (hit != null)
            {
                if (hit is ListBoxItem item)
                {
                    hitItem = item;
                    break;
                }
                hit = System.Windows.Media.VisualTreeHelper.GetParent(hit);
            }
            if (hitItem == null)
                return;
            if (hitItem.Tag is PickerEntry entry && entry.IsDirectory)
            {
                filterBox.Text = string.Empty;
                LoadDirectory(entry.FullPath);
                return;
            }
            CommitSelection();
        };

        dialog.PreviewKeyDown += (_, e) =>
        {
            if (isComposing) return;
            if (e.Key == Key.Escape)
            {
                if (rootCombo.IsDropDownOpen)
                {
                    e.Handled = true;
                    rootCombo.IsDropDownOpen = false;
                    return;
                }
                e.Handled = true;
                dialog.DialogResult = false;
            }
            else if (e.Key == Key.A && (Keyboard.Modifiers & ModifierKeys.Control) == ModifierKeys.Control && multiSelect && !filterBox.IsKeyboardFocused)
            {
                e.Handled = true;
                listBox.SelectedItems.Clear();
                foreach (var obj in listBox.Items)
                {
                    if (obj is ListBoxItem lbi && lbi.Tag is PickerEntry entry && !entry.IsDirectory)
                        listBox.SelectedItems.Add(lbi);
                }
                UpdateSelectionState();
            }
            else if (e.Key == Key.Enter)
            {
                if (rootCombo.IsDropDownOpen) return;
                e.Handled = true;
                if (recapOnly && SelectedFileEntries().Count < minRecap) return;
                CommitSelection();
            }
        };

        cancelBtn.Click += (_, _) => dialog.DialogResult = false;
        if (recapBtn != null)
        {
            recapBtn.Click += (_, _) =>
            {
                if (SelectedFileEntries().Count < minRecap) return;
                wantsRecap = true;
                CommitSelection();
            };
        }
        confirmBtn.Click += (_, _) =>
        {
            if (recapOnly && SelectedFileEntries().Count < minRecap) return;
            wantsRecap = recapOnly;
            CommitSelection();
        };

        dialog.Closed += (_, _) => SetComposing(false);
        LoadDirectory(startDir);
        if (dialog.ShowDialog() == true)
        {
            openRecap = wantsRecap;
            return selectedFilePaths;
        }
        return new List<string>();
    }

    private static void ApplyModernScrollBarStyle(Window dialog, bool isDark)
    {
        var thumbNormal = isDark ? "#42FFFFFF" : "#3818222E";
        var thumbHover = isDark ? "#6EFFFFFF" : "#6018222E";
        var thumbDrag = isDark ? "#9EFFFFFF" : "#8C18222E";
        var railHover = isDark ? "#14FFFFFF" : "#1218222E";

        var xaml = $@"
<Style xmlns=""http://schemas.microsoft.com/winfx/2006/xaml/presentation""
       xmlns:x=""http://schemas.microsoft.com/winfx/2006/xaml""
       TargetType=""ScrollBar"">
  <Setter Property=""Background"" Value=""Transparent"" />
  <Style.Triggers>
    <Trigger Property=""Orientation"" Value=""Vertical"">
      <Setter Property=""Width"" Value=""12"" />
      <Setter Property=""MinWidth"" Value=""12"" />
      <Setter Property=""Template"">
        <Setter.Value>
          <ControlTemplate TargetType=""ScrollBar"">
            <Grid Background=""Transparent"">
              <Border x:Name=""RailBg"" Width=""8"" HorizontalAlignment=""Right"" Margin=""0,2,1,2"" CornerRadius=""4"" Background=""Transparent"" />
              <Track x:Name=""PART_Track"" IsDirectionReversed=""True"">
                <Track.DecreaseRepeatButton>
                  <RepeatButton Command=""ScrollBar.PageUpCommand"" Focusable=""False"" Background=""Transparent"" BorderThickness=""0"">
                    <RepeatButton.Template>
                      <ControlTemplate TargetType=""RepeatButton"">
                        <Border Background=""Transparent"" />
                      </ControlTemplate>
                    </RepeatButton.Template>
                  </RepeatButton>
                </Track.DecreaseRepeatButton>
                <Track.IncreaseRepeatButton>
                  <RepeatButton Command=""ScrollBar.PageDownCommand"" Focusable=""False"" Background=""Transparent"" BorderThickness=""0"">
                    <RepeatButton.Template>
                      <ControlTemplate TargetType=""RepeatButton"">
                        <Border Background=""Transparent"" />
                      </ControlTemplate>
                    </RepeatButton.Template>
                  </RepeatButton>
                </Track.IncreaseRepeatButton>
                <Track.Thumb>
                  <Thumb MinHeight=""28"">
                    <Thumb.Template>
                      <ControlTemplate TargetType=""Thumb"">
                        <Border x:Name=""ThumbPill"" Width=""4"" HorizontalAlignment=""Right"" Margin=""0,2,3,2"" CornerRadius=""2"" Background=""{thumbNormal}"" />
                        <ControlTemplate.Triggers>
                          <Trigger Property=""IsMouseOver"" Value=""True"">
                            <Setter TargetName=""ThumbPill"" Property=""Width"" Value=""8"" />
                            <Setter TargetName=""ThumbPill"" Property=""Margin"" Value=""0,2,1,2"" />
                            <Setter TargetName=""ThumbPill"" Property=""CornerRadius"" Value=""4"" />
                            <Setter TargetName=""ThumbPill"" Property=""Background"" Value=""{thumbHover}"" />
                          </Trigger>
                          <Trigger Property=""IsDragging"" Value=""True"">
                            <Setter TargetName=""ThumbPill"" Property=""Width"" Value=""8"" />
                            <Setter TargetName=""ThumbPill"" Property=""Margin"" Value=""0,2,1,2"" />
                            <Setter TargetName=""ThumbPill"" Property=""CornerRadius"" Value=""4"" />
                            <Setter TargetName=""ThumbPill"" Property=""Background"" Value=""{thumbDrag}"" />
                          </Trigger>
                        </ControlTemplate.Triggers>
                      </ControlTemplate>
                    </Thumb.Template>
                  </Thumb>
                </Track.Thumb>
              </Track>
            </Grid>
            <ControlTemplate.Triggers>
              <Trigger Property=""IsMouseOver"" Value=""True"">
                <Setter TargetName=""RailBg"" Property=""Background"" Value=""{railHover}"" />
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Trigger>
    <Trigger Property=""Orientation"" Value=""Horizontal"">
      <Setter Property=""Height"" Value=""12"" />
      <Setter Property=""MinHeight"" Value=""12"" />
      <Setter Property=""Template"">
        <Setter.Value>
          <ControlTemplate TargetType=""ScrollBar"">
            <Grid Background=""Transparent"">
              <Border x:Name=""RailBgH"" Height=""8"" VerticalAlignment=""Bottom"" Margin=""2,0,2,1"" CornerRadius=""4"" Background=""Transparent"" />
              <Track x:Name=""PART_Track"" IsDirectionReversed=""False"">
                <Track.DecreaseRepeatButton>
                  <RepeatButton Command=""ScrollBar.PageLeftCommand"" Focusable=""False"" Background=""Transparent"" BorderThickness=""0"">
                    <RepeatButton.Template>
                      <ControlTemplate TargetType=""RepeatButton"">
                        <Border Background=""Transparent"" />
                      </ControlTemplate>
                    </RepeatButton.Template>
                  </RepeatButton>
                </Track.DecreaseRepeatButton>
                <Track.IncreaseRepeatButton>
                  <RepeatButton Command=""ScrollBar.PageRightCommand"" Focusable=""False"" Background=""Transparent"" BorderThickness=""0"">
                    <RepeatButton.Template>
                      <ControlTemplate TargetType=""RepeatButton"">
                        <Border Background=""Transparent"" />
                      </ControlTemplate>
                    </RepeatButton.Template>
                  </RepeatButton>
                </Track.IncreaseRepeatButton>
                <Track.Thumb>
                  <Thumb MinWidth=""28"">
                    <Thumb.Template>
                      <ControlTemplate TargetType=""Thumb"">
                        <Border x:Name=""ThumbPillH"" Height=""4"" VerticalAlignment=""Bottom"" Margin=""2,0,2,3"" CornerRadius=""2"" Background=""{thumbNormal}"" />
                        <ControlTemplate.Triggers>
                          <Trigger Property=""IsMouseOver"" Value=""True"">
                            <Setter TargetName=""ThumbPillH"" Property=""Height"" Value=""8"" />
                            <Setter TargetName=""ThumbPillH"" Property=""Margin"" Value=""2,0,2,1"" />
                            <Setter TargetName=""ThumbPillH"" Property=""CornerRadius"" Value=""4"" />
                            <Setter TargetName=""ThumbPillH"" Property=""Background"" Value=""{thumbHover}"" />
                          </Trigger>
                          <Trigger Property=""IsDragging"" Value=""True"">
                            <Setter TargetName=""ThumbPillH"" Property=""Height"" Value=""8"" />
                            <Setter TargetName=""ThumbPillH"" Property=""Margin"" Value=""2,0,2,1"" />
                            <Setter TargetName=""ThumbPillH"" Property=""CornerRadius"" Value=""4"" />
                            <Setter TargetName=""ThumbPillH"" Property=""Background"" Value=""{thumbDrag}"" />
                          </Trigger>
                        </ControlTemplate.Triggers>
                      </ControlTemplate>
                    </Thumb.Template>
                  </Thumb>
                </Track.Thumb>
              </Track>
            </Grid>
            <ControlTemplate.Triggers>
              <Trigger Property=""IsMouseOver"" Value=""True"">
                <Setter TargetName=""RailBgH"" Property=""Background"" Value=""{railHover}"" />
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Trigger>
  </Style.Triggers>
</Style>";
        if (System.Windows.Markup.XamlReader.Parse(xaml) is Style sbStyle)
            dialog.Resources[typeof(System.Windows.Controls.Primitives.ScrollBar)] = sbStyle;
    }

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

    private static UIElement CreateEntryIcon(PickerEntry entry, DialogPalette palette)
    {
        if (entry.IsDirectory)
        {
            var folderCanvas = new Canvas
            {
                Width = 16,
                Height = 16,
                VerticalAlignment = VerticalAlignment.Center,
                HorizontalAlignment = HorizontalAlignment.Center,
            };
            folderCanvas.Children.Add(new System.Windows.Shapes.Path
            {
                Data = Geometry.Parse("M 1.5 3.5 A 1.2 1.2 0 0 1 2.7 2.3 H 6.2 L 7.6 3.8 H 13.3 A 1.2 1.2 0 0 1 14.5 5 V 12.3 A 1.2 1.2 0 0 1 13.3 13.5 H 2.7 A 1.2 1.2 0 0 1 1.5 12.3 Z"),
                Fill = palette.FolderTint,
            });
            return folderCanvas;
        }

        var canvas = new Canvas
        {
            Width = 16,
            Height = 16,
            VerticalAlignment = VerticalAlignment.Center,
            HorizontalAlignment = HorizontalAlignment.Center,
        };

        if (IsTrackExtension(entry.Name))
        {
            // Dedicated vector trail icon: curved path with start and end waypoints.
            var routePath = new System.Windows.Shapes.Path
            {
                Stroke = palette.Accent,
                StrokeThickness = 1.65,
                StrokeStartLineCap = PenLineCap.Round,
                StrokeEndLineCap = PenLineCap.Round,
                StrokeLineJoin = PenLineJoin.Round,
                Data = Geometry.Parse("M 3,12.5 C 4.5,6.5 7.5,11 9.5,7.2 C 10.8,4.6 12.2,4.2 13.5,3.5"),
            };
            var startDot = new System.Windows.Shapes.Ellipse
            {
                Width = 3.6,
                Height = 3.6,
                Fill = Freeze(Color.FromRgb(0x24, 0x9E, 0x58)),
            };
            Canvas.SetLeft(startDot, 1.2);
            Canvas.SetTop(startDot, 10.7);

            var endDot = new System.Windows.Shapes.Ellipse
            {
                Width = 3.6,
                Height = 3.6,
                Fill = Freeze(Color.FromRgb(0xDF, 0x2B, 0x1D)),
            };
            Canvas.SetLeft(endDot, 11.7);
            Canvas.SetTop(endDot, 1.7);

            canvas.Children.Add(routePath);
            canvas.Children.Add(startDot);
            canvas.Children.Add(endDot);
        }
        else
        {
            // Windows-style blank folded-corner document icon for non-track files.
            var docBody = new System.Windows.Shapes.Path
            {
                Stroke = palette.Muted,
                StrokeThickness = 1.2,
                Fill = palette.ControlBg,
                Data = Geometry.Parse("M 3,1.5 L 10,1.5 L 13,4.5 L 13,14.5 L 3,14.5 Z"),
            };
            var docFold = new System.Windows.Shapes.Path
            {
                Stroke = palette.Muted,
                StrokeThickness = 1.1,
                Data = Geometry.Parse("M 10,1.5 L 10,4.5 L 13,4.5"),
            };
            canvas.Children.Add(docBody);
            canvas.Children.Add(docFold);
        }

        return canvas;
    }

    private static ListBoxItem BuildListItem(PickerEntry entry, DialogPalette palette)
    {
        var row = new Grid { Margin = new Thickness(6, 5, 14, 5) };
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(24) });
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var glyph = CreateEntryIcon(entry, palette);
        Grid.SetColumn(glyph, 0);

        var nameText = new TextBlock
        {
            Text = entry.Name,
            Foreground = palette.Text,
            VerticalAlignment = VerticalAlignment.Center,
            TextTrimming = TextTrimming.CharacterEllipsis,
            FontSize = 13,
        };
        Grid.SetColumn(nameText, 1);

        var metaText = new TextBlock
        {
            Text = entry.Meta,
            Foreground = palette.Muted,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(12, 0, 0, 0),
            FontSize = 11.5,
        };
        Grid.SetColumn(metaText, 2);

        row.Children.Add(glyph);
        row.Children.Add(nameText);
        row.Children.Add(metaText);

        return new ListBoxItem
        {
            Tag = entry,
            Content = row,
            Padding = new Thickness(0),
            Background = Brushes.Transparent,
            BorderThickness = new Thickness(0),
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
            ToolTip = entry.Name,
        };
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

    private static Style CreateListItemStyle(DialogPalette palette)
    {
        var style = new Style(typeof(ListBoxItem));
        style.Setters.Add(new Setter(Control.BackgroundProperty, Brushes.Transparent));
        style.Setters.Add(new Setter(Control.ForegroundProperty, palette.Text));
        style.Setters.Add(new Setter(Control.BorderThicknessProperty, new Thickness(0)));
        style.Setters.Add(new Setter(Control.PaddingProperty, new Thickness(0)));
        style.Setters.Add(new Setter(Control.HorizontalContentAlignmentProperty, HorizontalAlignment.Stretch));
        style.Setters.Add(new Setter(FrameworkElement.FocusVisualStyleProperty, null));

        var borderFactory = new FrameworkElementFactory(typeof(Border));
        borderFactory.Name = "ItemBg";
        borderFactory.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Control.BackgroundProperty));
        borderFactory.SetValue(Border.CornerRadiusProperty, new CornerRadius(4));
        borderFactory.SetValue(Border.SnapsToDevicePixelsProperty, true);

        var presenterFactory = new FrameworkElementFactory(typeof(ContentPresenter));
        presenterFactory.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Stretch);
        presenterFactory.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
        borderFactory.AppendChild(presenterFactory);

        var template = new ControlTemplate(typeof(ListBoxItem)) { VisualTree = borderFactory };
        var hoverTrigger = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
        hoverTrigger.Setters.Add(new Setter(Border.BackgroundProperty, palette.HoverRow, "ItemBg"));
        template.Triggers.Add(hoverTrigger);

        var selectedTrigger = new Trigger { Property = ListBoxItem.IsSelectedProperty, Value = true };
        selectedTrigger.Setters.Add(new Setter(Border.BackgroundProperty, palette.SelectedRow, "ItemBg"));
        template.Triggers.Add(selectedTrigger);

        style.Setters.Add(new Setter(Control.TemplateProperty, template));
        return style;
    }

    internal static Button CreateButton(string text, bool primary, DialogPalette palette)
    {
        var borderFactory = new FrameworkElementFactory(typeof(Border));
        borderFactory.Name = "BtnBg";
        borderFactory.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Control.BackgroundProperty));
        borderFactory.SetValue(Border.BorderBrushProperty, new TemplateBindingExtension(Control.BorderBrushProperty));
        borderFactory.SetValue(Border.BorderThicknessProperty, new TemplateBindingExtension(Control.BorderThicknessProperty));
        borderFactory.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Control.PaddingProperty));
        borderFactory.SetValue(Border.CornerRadiusProperty, new CornerRadius(5));
        borderFactory.SetValue(Border.SnapsToDevicePixelsProperty, true);

        var contentFactory = new FrameworkElementFactory(typeof(ContentPresenter));
        contentFactory.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
        contentFactory.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
        borderFactory.AppendChild(contentFactory);

        var template = new ControlTemplate(typeof(Button)) { VisualTree = borderFactory };
        var hoverTrigger = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
        hoverTrigger.Setters.Add(new Setter(
            Border.BackgroundProperty,
            primary ? palette.PrimaryHover : palette.HoverRow,
            "BtnBg"));
        hoverTrigger.Setters.Add(new Setter(
            Border.BorderBrushProperty,
            primary ? palette.PrimaryHover : palette.Accent,
            "BtnBg"));
        template.Triggers.Add(hoverTrigger);

        var pressedTrigger = new Trigger { Property = ButtonBase.IsPressedProperty, Value = true };
        pressedTrigger.Setters.Add(new Setter(UIElement.OpacityProperty, 0.88, "BtnBg"));
        template.Triggers.Add(pressedTrigger);

        var disabledTrigger = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
        disabledTrigger.Setters.Add(new Setter(UIElement.OpacityProperty, 0.45, "BtnBg"));
        disabledTrigger.Setters.Add(new Setter(FrameworkElement.CursorProperty, Cursors.Arrow));
        template.Triggers.Add(disabledTrigger);

        return new Button
        {
            Content = text,
            MinHeight = 30,
            Padding = new Thickness(12, 4, 12, 4),
            VerticalAlignment = VerticalAlignment.Center,
            Background = primary ? palette.PrimaryBg : palette.ControlBg,
            Foreground = primary ? palette.PrimaryText : palette.Text,
            BorderBrush = primary ? palette.PrimaryBg : palette.Border,
            BorderThickness = new Thickness(1),
            Cursor = Cursors.Hand,
            Template = template,
        };
    }

    private static ControlTemplate CreateComboBoxTemplate(DialogPalette palette)
    {
        var rootGrid = new FrameworkElementFactory(typeof(Grid));

        var toggleBorder = new FrameworkElementFactory(typeof(Border));
        toggleBorder.Name = "ToggleBg";
        toggleBorder.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Stretch);
        toggleBorder.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Stretch);
        toggleBorder.SetValue(FrameworkElement.MinHeightProperty, 30.0);
        toggleBorder.SetValue(Border.BackgroundProperty, palette.ControlBg);
        toggleBorder.SetValue(Border.BorderBrushProperty, palette.Border);
        toggleBorder.SetValue(Border.BorderThicknessProperty, new Thickness(1));
        toggleBorder.SetValue(Border.CornerRadiusProperty, new CornerRadius(5));
        toggleBorder.SetValue(Border.SnapsToDevicePixelsProperty, true);

        var toggleGrid = new FrameworkElementFactory(typeof(Grid));
        toggleGrid.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Stretch);
        toggleGrid.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Stretch);
        var colMain = new FrameworkElementFactory(typeof(ColumnDefinition));
        colMain.SetValue(ColumnDefinition.WidthProperty, new GridLength(1, GridUnitType.Star));
        var colArrow = new FrameworkElementFactory(typeof(ColumnDefinition));
        colArrow.SetValue(ColumnDefinition.WidthProperty, new GridLength(22));
        toggleGrid.AppendChild(colMain);
        toggleGrid.AppendChild(colArrow);

        var arrow = new FrameworkElementFactory(typeof(System.Windows.Shapes.Path));
        arrow.SetValue(Grid.ColumnProperty, 1);
        arrow.SetValue(System.Windows.Shapes.Path.DataProperty, Geometry.Parse("M 0 0 L 4 4 L 8 0 Z"));
        arrow.SetValue(System.Windows.Shapes.Shape.FillProperty, palette.Muted);
        arrow.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
        arrow.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
        toggleGrid.AppendChild(arrow);
        toggleBorder.AppendChild(toggleGrid);

        var toggleTemplate = new ControlTemplate(typeof(ToggleButton)) { VisualTree = toggleBorder };
        var toggleHover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
        toggleHover.Setters.Add(new Setter(Border.BackgroundProperty, palette.HoverRow, "ToggleBg"));
        toggleHover.Setters.Add(new Setter(Border.BorderBrushProperty, palette.Accent, "ToggleBg"));
        toggleTemplate.Triggers.Add(toggleHover);

        var toggle = new FrameworkElementFactory(typeof(ToggleButton));
        toggle.Name = "ToggleButton";
        toggle.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Stretch);
        toggle.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Stretch);
        toggle.SetValue(Control.TemplateProperty, toggleTemplate);
        toggle.SetValue(UIElement.FocusableProperty, false);
        toggle.SetValue(ButtonBase.ClickModeProperty, ClickMode.Press);
        toggle.SetBinding(ToggleButton.IsCheckedProperty, new Binding("IsDropDownOpen")
        {
            Mode = BindingMode.TwoWay,
            RelativeSource = new RelativeSource(RelativeSourceMode.TemplatedParent),
        });
        rootGrid.AppendChild(toggle);

        var contentSite = new FrameworkElementFactory(typeof(ContentPresenter));
        contentSite.Name = "ContentSite";
        contentSite.SetValue(UIElement.IsHitTestVisibleProperty, false);
        contentSite.SetValue(ContentPresenter.ContentProperty, new TemplateBindingExtension(ComboBox.SelectionBoxItemProperty));
        contentSite.SetValue(ContentPresenter.ContentTemplateProperty, new TemplateBindingExtension(ComboBox.SelectionBoxItemTemplateProperty));
        contentSite.SetValue(FrameworkElement.MarginProperty, new Thickness(8, 3, 22, 3));
        contentSite.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
        contentSite.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Left);
        rootGrid.AppendChild(contentSite);

        var popupBorder = new FrameworkElementFactory(typeof(Border));
        popupBorder.SetValue(Border.BackgroundProperty, palette.Surface);
        popupBorder.SetValue(Border.BorderBrushProperty, palette.Border);
        popupBorder.SetValue(Border.BorderThicknessProperty, new Thickness(1));
        popupBorder.SetValue(Border.CornerRadiusProperty, new CornerRadius(6));
        popupBorder.SetValue(Border.PaddingProperty, new Thickness(3));
        popupBorder.SetValue(Border.SnapsToDevicePixelsProperty, true);
        popupBorder.SetBinding(FrameworkElement.MinWidthProperty, new Binding("ActualWidth")
        {
            RelativeSource = new RelativeSource(RelativeSourceMode.TemplatedParent),
        });

        var scroll = new FrameworkElementFactory(typeof(ScrollViewer));
        scroll.SetValue(ScrollViewer.VerticalScrollBarVisibilityProperty, ScrollBarVisibility.Auto);
        var itemsHost = new FrameworkElementFactory(typeof(ItemsPresenter));
        scroll.AppendChild(itemsHost);
        popupBorder.AppendChild(scroll);

        var popup = new FrameworkElementFactory(typeof(Popup));
        popup.Name = "PART_Popup";
        popup.SetValue(Popup.PlacementProperty, PlacementMode.Bottom);
        popup.SetValue(Popup.AllowsTransparencyProperty, true);
        popup.SetValue(UIElement.FocusableProperty, false);
        popup.SetValue(Popup.PopupAnimationProperty, PopupAnimation.Fade);
        popup.SetBinding(Popup.IsOpenProperty, new Binding("IsDropDownOpen")
        {
            RelativeSource = new RelativeSource(RelativeSourceMode.TemplatedParent),
        });
        popup.AppendChild(popupBorder);
        rootGrid.AppendChild(popup);

        return new ControlTemplate(typeof(ComboBox)) { VisualTree = rootGrid };
    }

    private static Style CreateComboBoxItemStyle(DialogPalette palette)
    {
        var style = new Style(typeof(ComboBoxItem));
        style.Setters.Add(new Setter(Control.BackgroundProperty, Brushes.Transparent));
        style.Setters.Add(new Setter(Control.ForegroundProperty, palette.Text));
        style.Setters.Add(new Setter(Control.PaddingProperty, new Thickness(8, 5, 8, 5)));
        style.Setters.Add(new Setter(FrameworkElement.CursorProperty, Cursors.Hand));
        style.Setters.Add(new Setter(FrameworkElement.FocusVisualStyleProperty, null));

        var borderFactory = new FrameworkElementFactory(typeof(Border));
        borderFactory.Name = "CbItemBg";
        borderFactory.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Control.BackgroundProperty));
        borderFactory.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Control.PaddingProperty));
        borderFactory.SetValue(Border.CornerRadiusProperty, new CornerRadius(4));
        borderFactory.SetValue(Border.SnapsToDevicePixelsProperty, true);

        var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
        presenter.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
        borderFactory.AppendChild(presenter);

        var template = new ControlTemplate(typeof(ComboBoxItem)) { VisualTree = borderFactory };
        var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
        hover.Setters.Add(new Setter(Border.BackgroundProperty, palette.HoverRow, "CbItemBg"));
        template.Triggers.Add(hover);

        var selected = new Trigger { Property = ComboBoxItem.IsSelectedProperty, Value = true };
        selected.Setters.Add(new Setter(Border.BackgroundProperty, palette.SelectedRow, "CbItemBg"));
        template.Triggers.Add(selected);

        style.Setters.Add(new Setter(Control.TemplateProperty, template));
        return style;
    }

    private static SolidColorBrush Freeze(Color color)
    {
        var brush = new SolidColorBrush(color);
        brush.Freeze();
        return brush;
    }
}
