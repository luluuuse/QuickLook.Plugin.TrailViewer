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
        var palette = ResolveCurrentPalette();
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
        ApplyWindowTitleBarTheme(dialog, isDark, palette);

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

        var newFolderBtn = CreateIconButton(PlusIconData, english ? "New folder" : "新建文件夹", primary: false, palette);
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
            Text = english ? "Filename" : "文件名",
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
            FocusVisualStyle = null,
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
                error = english ? "Enter a filename." : "请输入文件名。";
                return null;
            }
            if (raw.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0
                || raw == "." || raw == ".."
                || OverlayTransfer.IsReservedWindowsDeviceName(raw))
            {
                error = english
                    ? "Filename contains invalid characters."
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
            var folderWord = folderCount == 1 ? "folder" : "folders";
            var fileWord = fileCount == 1 ? "track file" : "track files";
            statusLabel.Text = english
                ? $"{folderCount} {folderWord} · {fileCount} {fileWord}"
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
            if (string.IsNullOrEmpty(name)
                || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0
                || name == "." || name == ".."
                || OverlayTransfer.IsReservedWindowsDeviceName(name))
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
}
