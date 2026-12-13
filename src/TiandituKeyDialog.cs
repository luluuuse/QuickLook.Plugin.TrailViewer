using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace QuickLook.Plugin.TrailViewer;

internal static class TiandituKeyDialog
{
    internal static bool Show(Window owner, bool english)
    {
        var isDark = TrackPickerDialog.IsCurrentThemeDark();
        var palette = isDark ? TrackPickerDialog.DarkPalette : TrackPickerDialog.LightPalette;
        var dialog = new Window
        {
            Owner = owner,
            Title = english ? "TrailViewer · Tianditu key" : "TrailViewer · 天地图密钥",
            Width = 430,
            SizeToContent = SizeToContent.Height,
            ResizeMode = ResizeMode.NoResize,
            Background = palette.Bg,
            Foreground = palette.Text,
            WindowStartupLocation = owner == null
                ? WindowStartupLocation.CenterScreen
                : WindowStartupLocation.CenterOwner,
            ShowInTaskbar = false,
        };
        TrackPickerDialog.ApplyWindowTitleBarTheme(dialog, isDark);

        var panel = new StackPanel { Margin = new Thickness(16) };
        panel.Children.Add(new TextBlock
        {
            Text = english
                ? "Enter your Tianditu developer key (32 hexadecimal characters)."
                : "输入天地图开发者密钥（32 位十六进制）。",
            FontWeight = FontWeights.SemiBold,
            Foreground = palette.Text,
            Margin = new Thickness(0, 0, 0, 8),
        });
        panel.Children.Add(new TextBlock
        {
            Text = english
                ? "The key is encrypted for the current Windows user. TrailViewer decrypts it only for this "
                    + "preview and the WebView requests Tianditu directly. It is not written to page URLs, "
                    + "browser storage, logs or release packages."
                : "密钥会使用当前 Windows 用户凭据加密。TrailViewer 只在本次预览中解密，由 WebView 直接请求"
                    + "天地图；它不会写入页面地址、浏览器存储、日志或安装包。",
            Foreground = palette.Muted,
            TextWrapping = TextWrapping.Wrap,
            Margin = new Thickness(0, 0, 0, 12),
        });

        var status = new TextBlock
        {
            Text = TiandituKeyStore.HasKey()
                ? (english ? "A key is already configured. Enter a new value to replace it." : "当前已配置密钥。输入新值可替换。")
                : "",
            Foreground = palette.Muted,
            TextWrapping = TextWrapping.Wrap,
            Margin = new Thickness(0, 0, 0, 8),
        };
        var input = new PasswordBox
        {
            MaxLength = 64,
            MinHeight = 30,
            Padding = new Thickness(8, 4, 8, 4),
            VerticalContentAlignment = VerticalAlignment.Center,
            Background = palette.ControlBg,
            Foreground = palette.Text,
            BorderBrush = palette.Border,
            BorderThickness = new Thickness(1),
            CaretBrush = palette.Accent,
        };
        input.PasswordChanged += (_, _) =>
        {
            status.Text = TiandituKeyStore.IsValid(input.Password)
                ? (english ? "The key format is valid." : "密钥格式有效，保存后即可使用天地图。")
                : (english
                    ? "Invalid key format: enter 32 hexadecimal characters."
                    : "密钥格式无效：需要 32 位十六进制字符。");
            status.Foreground = TiandituKeyStore.IsValid(input.Password)
                ? palette.SuccessText
                : palette.ErrorText;
        };
        panel.Children.Add(input);
        panel.Children.Add(status);

        var buttons = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            HorizontalAlignment = HorizontalAlignment.Right,
            Margin = new Thickness(0, 12, 0, 0),
        };
        var cancel = TrackPickerDialog.CreateButton(english ? "Cancel" : "取消", primary: false, palette);
        cancel.IsCancel = true;
        cancel.Click += (_, _) => dialog.DialogResult = false;
        var save = TrackPickerDialog.CreateButton(english ? "Save" : "保存", primary: true, palette);
        save.Margin = new Thickness(8, 0, 0, 0);
        save.IsDefault = true;
        save.Click += (_, _) =>
        {
            if (!TiandituKeyStore.IsValid(input.Password))
            {
                status.Text = english
                    ? "Enter a valid 32-character hexadecimal key."
                    : "请输入有效的 32 位十六进制密钥。";
                status.Foreground = palette.ErrorText;
                return;
            }
            if (!TiandituKeyStore.Save(input.Password))
            {
                status.Text = english
                    ? "Could not save the key. Check the current user's data-directory permissions."
                    : "无法保存密钥，请检查当前用户的数据目录权限。";
                status.Foreground = palette.ErrorText;
                return;
            }
            input.Clear();
            dialog.DialogResult = true;
        };
        buttons.Children.Add(cancel);
        buttons.Children.Add(save);
        panel.Children.Add(buttons);

        dialog.Content = panel;
        dialog.Loaded += (_, _) => input.Focus();
        return dialog.ShowDialog() == true;
    }

    internal static bool Remove(Window? owner, bool english)
    {
        var isDark = TrackPickerDialog.IsCurrentThemeDark();
        var palette = isDark ? TrackPickerDialog.DarkPalette : TrackPickerDialog.LightPalette;
        var dialog = new Window
        {
            Owner = owner,
            Title = english ? "TrailViewer · Remove Tianditu key" : "TrailViewer · 移除天地图密钥",
            Width = 380,
            SizeToContent = SizeToContent.Height,
            ResizeMode = ResizeMode.NoResize,
            Background = palette.Bg,
            Foreground = palette.Text,
            WindowStartupLocation = owner == null
                ? WindowStartupLocation.CenterScreen
                : WindowStartupLocation.CenterOwner,
            ShowInTaskbar = false,
        };
        TrackPickerDialog.ApplyWindowTitleBarTheme(dialog, isDark);

        var panel = new StackPanel { Margin = new Thickness(16) };
        panel.Children.Add(new TextBlock
        {
            Text = english
                ? "Remove the Tianditu key saved for the current Windows user?"
                : "移除当前 Windows 用户保存的天地图密钥？",
            Foreground = palette.Text,
            TextWrapping = TextWrapping.Wrap,
            Margin = new Thickness(0, 0, 0, 14),
        });

        var buttons = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            HorizontalAlignment = HorizontalAlignment.Right,
        };
        var cancel = TrackPickerDialog.CreateButton(english ? "Cancel" : "取消", primary: false, palette);
        cancel.IsCancel = true;
        cancel.Click += (_, _) => dialog.DialogResult = false;
        var confirm = TrackPickerDialog.CreateButton(english ? "Remove" : "移除", primary: true, palette);
        confirm.Margin = new Thickness(8, 0, 0, 0);
        confirm.IsDefault = true;
        confirm.Click += (_, _) => dialog.DialogResult = true;
        buttons.Children.Add(cancel);
        buttons.Children.Add(confirm);
        panel.Children.Add(buttons);
        dialog.Content = panel;

        if (dialog.ShowDialog() != true) return false;
        return TiandituKeyStore.Delete();
    }
}
