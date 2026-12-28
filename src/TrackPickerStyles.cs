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
        bg: Freeze(Color.FromRgb(0x18, 0x18, 0x18)),
        surface: Freeze(Color.FromRgb(0x1E, 0x1E, 0x1E)),
        controlBg: Freeze(Color.FromRgb(0x25, 0x25, 0x25)),
        border: Freeze(Color.FromRgb(0x44, 0x44, 0x44)),
        text: Freeze(Color.FromRgb(0xE6, 0xE6, 0xE6)),
        muted: Freeze(Color.FromRgb(0xAE, 0xB8, 0xC4)),
        accent: Freeze(Color.FromRgb(0x5C, 0xB3, 0xFF)),
        primaryBg: Freeze(Color.FromRgb(0x16, 0x6E, 0xC7)),
        primaryHover: Freeze(Color.FromRgb(0x12, 0x5D, 0xA8)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x86, 0xEF, 0xAC)),
        errorText: Freeze(Color.FromRgb(0xFC, 0xA5, 0xA5)),
        folderTint: Freeze(Color.FromRgb(0xF5, 0xB8, 0x41)),
        selectedRow: Freeze(Color.FromRgb(0x1E, 0x3A, 0x5F)),
        hoverRow: Freeze(Color.FromRgb(0x38, 0x38, 0x38)));

    internal static readonly DialogPalette SlatePalette = new(
        bg: Freeze(Color.FromRgb(0x14, 0x1A, 0x22)),
        surface: Freeze(Color.FromRgb(0x19, 0x20, 0x29)),
        controlBg: Freeze(Color.FromRgb(0x1F, 0x29, 0x35)),
        border: Freeze(Color.FromRgb(0x34, 0x43, 0x54)),
        text: Freeze(Color.FromRgb(0xE6, 0xED, 0xF5)),
        muted: Freeze(Color.FromRgb(0x93, 0xA3, 0xB5)),
        accent: Freeze(Color.FromRgb(0x58, 0xAE, 0xED)),
        primaryBg: Freeze(Color.FromRgb(0x29, 0x7B, 0xB8)),
        primaryHover: Freeze(Color.FromRgb(0x21, 0x68, 0x9E)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x7E, 0xE7, 0x87)),
        errorText: Freeze(Color.FromRgb(0xFC, 0xA5, 0xA5)),
        folderTint: Freeze(Color.FromRgb(0xF0, 0xA4, 0x29)),
        selectedRow: Freeze(Color.FromRgb(0x1E, 0x37, 0x50)),
        hoverRow: Freeze(Color.FromRgb(0x2D, 0x3A, 0x4A)));

    internal static readonly DialogPalette ForestPalette = new(
        bg: Freeze(Color.FromRgb(0x11, 0x1A, 0x16)),
        surface: Freeze(Color.FromRgb(0x15, 0x21, 0x1C)),
        controlBg: Freeze(Color.FromRgb(0x1B, 0x2A, 0x23)),
        border: Freeze(Color.FromRgb(0x2E, 0x45, 0x3A)),
        text: Freeze(Color.FromRgb(0xE6, 0xF0, 0xEA)),
        muted: Freeze(Color.FromRgb(0x93, 0xAB, 0xA0)),
        accent: Freeze(Color.FromRgb(0x5C, 0xD6, 0x93)),
        primaryBg: Freeze(Color.FromRgb(0x1F, 0x7A, 0x4A)),
        primaryHover: Freeze(Color.FromRgb(0x19, 0x64, 0x3C)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x7E, 0xE7, 0x87)),
        errorText: Freeze(Color.FromRgb(0xFC, 0xA5, 0xA5)),
        folderTint: Freeze(Color.FromRgb(0xE5, 0xA9, 0x3C)),
        selectedRow: Freeze(Color.FromRgb(0x1B, 0x3E, 0x2C)),
        hoverRow: Freeze(Color.FromRgb(0x28, 0x3C, 0x33)));

    internal static readonly DialogPalette DesertPalette = new(
        bg: Freeze(Color.FromRgb(0x1A, 0x15, 0x12)),
        surface: Freeze(Color.FromRgb(0x21, 0x1B, 0x17)),
        controlBg: Freeze(Color.FromRgb(0x28, 0x20, 0x1B)),
        border: Freeze(Color.FromRgb(0x47, 0x3A, 0x31)),
        text: Freeze(Color.FromRgb(0xF0, 0xE8, 0xDF)),
        muted: Freeze(Color.FromRgb(0xB0, 0x9F, 0x90)),
        accent: Freeze(Color.FromRgb(0xF5, 0xA2, 0x5D)),
        primaryBg: Freeze(Color.FromRgb(0xB8, 0x56, 0x14)),
        primaryHover: Freeze(Color.FromRgb(0x9E, 0x47, 0x0E)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x7E, 0xE7, 0x87)),
        errorText: Freeze(Color.FromRgb(0xFC, 0xA5, 0xA5)),
        folderTint: Freeze(Color.FromRgb(0xE5, 0xB8, 0x4B)),
        selectedRow: Freeze(Color.FromRgb(0x4A, 0x2B, 0x18)),
        hoverRow: Freeze(Color.FromRgb(0x3A, 0x2F, 0x28)));

    internal static readonly DialogPalette IosDarkPalette = new(
        bg: Freeze(Color.FromRgb(0x11, 0x16, 0x1E)),
        surface: Freeze(Color.FromRgb(0x1C, 0x22, 0x2B)),
        controlBg: Freeze(Color.FromRgb(0x24, 0x2B, 0x36)),
        border: Freeze(Color.FromRgb(0x36, 0x41, 0x50)),
        text: Freeze(Color.FromRgb(0xF5, 0xF8, 0xFC)),
        muted: Freeze(Color.FromRgb(0xA8, 0xB4, 0xC4)),
        accent: Freeze(Color.FromRgb(0x64, 0xD2, 0xFF)),
        primaryBg: Freeze(Color.FromRgb(0x00, 0x66, 0xD6)),
        primaryHover: Freeze(Color.FromRgb(0x00, 0x55, 0xB3)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x5C, 0xE6, 0x7D)),
        errorText: Freeze(Color.FromRgb(0xFF, 0x69, 0x61)),
        folderTint: Freeze(Color.FromRgb(0xFF, 0xD6, 0x0A)),
        selectedRow: Freeze(Color.FromRgb(0x1C, 0x3A, 0x54)),
        hoverRow: Freeze(Color.FromRgb(0x2B, 0x34, 0x42)));

    internal static readonly DialogPalette IosLightPalette = new(
        bg: Freeze(Color.FromRgb(0xEE, 0xF2, 0xF6)),
        surface: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        controlBg: Freeze(Color.FromRgb(0xF7, 0xF9, 0xFC)),
        border: Freeze(Color.FromRgb(0xD0, 0xD7, 0xE2)),
        text: Freeze(Color.FromRgb(0x10, 0x18, 0x24)),
        muted: Freeze(Color.FromRgb(0x4E, 0x5A, 0x6A)),
        accent: Freeze(Color.FromRgb(0x00, 0x7A, 0xFF)),
        primaryBg: Freeze(Color.FromRgb(0x00, 0x66, 0xD6)),
        primaryHover: Freeze(Color.FromRgb(0x00, 0x55, 0xB3)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x13, 0x6B, 0x2C)),
        errorText: Freeze(Color.FromRgb(0xC8, 0x1E, 0x14)),
        folderTint: Freeze(Color.FromRgb(0xD9, 0x8A, 0x16)),
        selectedRow: Freeze(Color.FromRgb(0xDB, 0xEC, 0xFF)),
        hoverRow: Freeze(Color.FromRgb(0xEC, 0xF1, 0xF7)));

    internal static readonly DialogPalette LightPalette = new(
        bg: Freeze(Color.FromRgb(0xEE, 0xF2, 0xF6)),
        surface: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        controlBg: Freeze(Color.FromRgb(0xF2, 0xF5, 0xF9)),
        border: Freeze(Color.FromRgb(0xD0, 0xD7, 0xE2)),
        text: Freeze(Color.FromRgb(0x14, 0x1C, 0x24)),
        muted: Freeze(Color.FromRgb(0x4E, 0x5D, 0x6C)),
        accent: Freeze(Color.FromRgb(0x1B, 0x65, 0xC4)),
        primaryBg: Freeze(Color.FromRgb(0x1B, 0x65, 0xC4)),
        primaryHover: Freeze(Color.FromRgb(0x15, 0x51, 0xA0)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x12, 0x6B, 0x32)),
        errorText: Freeze(Color.FromRgb(0xB4, 0x23, 0x18)),
        folderTint: Freeze(Color.FromRgb(0xD9, 0x8A, 0x16)),
        selectedRow: Freeze(Color.FromRgb(0xDC, 0xEB, 0xFF)),
        hoverRow: Freeze(Color.FromRgb(0xE7, 0xED, 0xF5)));

    internal static readonly DialogPalette SwissPalette = new(
        bg: Freeze(Color.FromRgb(0xEC, 0xEA, 0xE2)),
        surface: Freeze(Color.FromRgb(0xFA, 0xF8, 0xF3)),
        controlBg: Freeze(Color.FromRgb(0xF3, 0xEE, 0xE4)),
        border: Freeze(Color.FromRgb(0xC9, 0xC1, 0xB2)),
        text: Freeze(Color.FromRgb(0x1C, 0x26, 0x32)),
        muted: Freeze(Color.FromRgb(0x52, 0x5E, 0x6C)),
        accent: Freeze(Color.FromRgb(0xB8, 0x20, 0x14)),
        primaryBg: Freeze(Color.FromRgb(0xC5, 0x22, 0x16)),
        primaryHover: Freeze(Color.FromRgb(0xA8, 0x1C, 0x11)),
        primaryText: Freeze(Color.FromRgb(0xFF, 0xFF, 0xFF)),
        successText: Freeze(Color.FromRgb(0x12, 0x6B, 0x32)),
        errorText: Freeze(Color.FromRgb(0xB4, 0x23, 0x18)),
        folderTint: Freeze(Color.FromRgb(0xB4, 0x53, 0x09)),
        selectedRow: Freeze(Color.FromRgb(0xF5, 0xE0, 0xDC)),
        hoverRow: Freeze(Color.FromRgb(0xEB, 0xE5, 0xD9)));

    internal const string UpArrowIconData = "M12 19V5 M5 12l7-7 7 7";
    internal const string PlusIconData = "M12 5v14 M5 12h14";

    internal static bool IsCurrentThemeDark() =>
        ViewerPreferences.ResolveHostTheme() != QuickLook.Common.Plugin.Themes.Light;

    internal static DialogPalette ResolveCurrentPalette()
    {
        return ViewerPreferences.ResolveThemeId() switch
        {
            "swiss" => SwissPalette,
            "slate" => SlatePalette,
            "forest" => ForestPalette,
            "nordic" => LightPalette,
            "desert" => DesertPalette,
            "ios" => IsCurrentThemeDark() ? IosDarkPalette : IosLightPalette,
            _ => DarkPalette,
        };
    }

    private static int ToColorRef(Color color) => (color.B << 16) | (color.G << 8) | color.R;

    internal static void ApplyWindowTitleBarTheme(Window window, bool dark, DialogPalette? palette = null)
    {
        var activePalette = palette ?? (dark ? DarkPalette : LightPalette);
        window.SourceInitialized += (_, _) =>
        {
            var hwnd = new WindowInteropHelper(window).Handle;
            if (hwnd == IntPtr.Zero) return;
            var useDark = dark ? 1 : 0;
            // Win32 COLORREF is 0x00BBGGRR.
            var captionColor = ToColorRef(activePalette.Bg.Color);
            var textColor = ToColorRef(activePalette.Text.Color);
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
        borderFactory.SetValue(Border.BorderBrushProperty, Brushes.Transparent);
        borderFactory.SetValue(Border.BorderThicknessProperty, new Thickness(1));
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

        var focusTrigger = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
        focusTrigger.Setters.Add(new Setter(Border.BorderBrushProperty, palette.Accent, "ItemBg"));
        template.Triggers.Add(focusTrigger);

        style.Setters.Add(new Setter(Control.TemplateProperty, template));
        return style;
    }

    internal static Button CreateIconButton(string iconPathData, string text, bool primary, DialogPalette palette)
    {
        var panel = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            VerticalAlignment = VerticalAlignment.Center,
        };
        var iconPath = new System.Windows.Shapes.Path
        {
            Data = Geometry.Parse(iconPathData),
            Stroke = primary ? palette.PrimaryText : palette.Text,
            StrokeThickness = 2.0,
            StrokeStartLineCap = PenLineCap.Round,
            StrokeEndLineCap = PenLineCap.Round,
            StrokeLineJoin = PenLineJoin.Round,
            Width = 24,
            Height = 24,
        };
        var iconBox = new Viewbox
        {
            Width = 12,
            Height = 12,
            Margin = new Thickness(0, 0, 5, 0),
            VerticalAlignment = VerticalAlignment.Center,
            Child = iconPath,
        };
        var label = new TextBlock
        {
            Text = text,
            VerticalAlignment = VerticalAlignment.Center,
        };
        panel.Children.Add(iconBox);
        panel.Children.Add(label);

        var button = CreateButton(text, primary, palette);
        button.Content = panel;
        return button;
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

        var focusTrigger = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
        focusTrigger.Setters.Add(new Setter(
            Border.BorderBrushProperty,
            primary ? palette.PrimaryText : palette.Accent,
            "BtnBg"));
        focusTrigger.Setters.Add(new Setter(Border.BorderThicknessProperty, new Thickness(1.5), "BtnBg"));
        template.Triggers.Add(focusTrigger);

        var pressedTrigger = new Trigger { Property = ButtonBase.IsPressedProperty, Value = true };
        pressedTrigger.Setters.Add(new Setter(UIElement.OpacityProperty, 0.88, "BtnBg"));
        template.Triggers.Add(pressedTrigger);

        var disabledTrigger = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
        disabledTrigger.Setters.Add(new Setter(UIElement.OpacityProperty, 0.45, "BtnBg"));
        disabledTrigger.Setters.Add(new Setter(FrameworkElement.CursorProperty, Cursors.Arrow));
        template.Triggers.Add(disabledTrigger);

        var buttonStyle = new Style(typeof(Button));
        buttonStyle.Setters.Add(new Setter(FrameworkElement.CursorProperty, Cursors.Hand));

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
            FocusVisualStyle = null,
            Style = buttonStyle,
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
        toggleBorder.SetValue(Border.BorderBrushProperty, new TemplateBindingExtension(Control.BorderBrushProperty));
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
        toggle.SetValue(Control.BorderBrushProperty, new TemplateBindingExtension(Control.BorderBrushProperty));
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

        var comboTemplate = new ControlTemplate(typeof(ComboBox)) { VisualTree = rootGrid };
        var focusTrigger = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
        focusTrigger.Setters.Add(new Setter(Control.BorderBrushProperty, palette.Accent, "ToggleButton"));
        comboTemplate.Triggers.Add(focusTrigger);
        var focusWithinTrigger = new Trigger { Property = UIElement.IsKeyboardFocusWithinProperty, Value = true };
        focusWithinTrigger.Setters.Add(new Setter(Control.BorderBrushProperty, palette.Accent, "ToggleButton"));
        comboTemplate.Triggers.Add(focusWithinTrigger);
        return comboTemplate;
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
        borderFactory.SetValue(Border.BorderBrushProperty, Brushes.Transparent);
        borderFactory.SetValue(Border.BorderThicknessProperty, new Thickness(1));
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

        var focus = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
        focus.Setters.Add(new Setter(Border.BorderBrushProperty, palette.Accent, "CbItemBg"));
        template.Triggers.Add(focus);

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
