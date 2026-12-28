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
        var palette = ResolveCurrentPalette();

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
        ApplyWindowTitleBarTheme(dialog, isDark, palette);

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

        var upBtn = CreateIconButton(UpArrowIconData, english ? "Up" : "上级", primary: false, palette);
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
            FocusVisualStyle = null,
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
            Text = english ? "Filter by name…" : "筛选文件名…",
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
            recapBtn = CreateButton(english ? "✦ Recap" : "✦ 年度回顾", primary: false, palette);
            recapBtn.Margin = new Thickness(8, 0, 0, 0);
            recapBtn.IsEnabled = false;
            recapBtn.ToolTip = english
                ? $"Select at least {minRecap} {(minRecap == 1 ? "track" : "tracks")} to generate Annual Recap"
                : $"至少选择 {minRecap} 条轨迹即可直接生成年度回顾";
        }
        var confirmBtn = CreateButton(
            multiSelect
                ? (recapOnly
                    ? (english ? "✦ Annual Recap" : "✦ 生成年度回顾")
                    : (english ? "Overlay selected" : "叠入已选"))
                : (english ? "Append track" : "选择拼接"),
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
                    : (english ? "✦ Recap" : "✦ 年度回顾");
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
                            ? (english ? $"✦ Annual Recap ({pickedFiles.Count})" : $"✦ 生成年度回顾 ({pickedFiles.Count})")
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
                            ? $"Selected {pickedFiles.Count} tracks · {totalSizeText}"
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
                        ? (english ? "✦ Annual Recap" : "✦ 生成年度回顾")
                        : (english ? "Overlay selected" : "叠入已选");
                }
                var fileCount = allEntries.Count(e => !e.IsDirectory);
                var trackFileLabel = fileCount == 1 ? "track file" : "track files";
                statusLabel.Text = multiSelect
                    ? (english
                        ? $"{fileCount} {trackFileLabel} · Ctrl/Shift multi-select, Ctrl+A all"
                        : $"共 {fileCount} 个轨迹文件 · 按住 Ctrl / Shift 多选，Ctrl+A 全选")
                    : (english
                        ? $"{fileCount} {trackFileLabel} in folder"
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
}
