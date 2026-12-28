using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Threading;

namespace QuickLook.Plugin.TrailViewer;

/// <summary>
/// W, Q, E, S, C, M, T and measuring undo/redo, caught below the application instead of inside it. Measured:
/// QuickLook shows its preview with ShowActivated="False" and reads its own keys (Space, Esc, arrows) through a
/// global keyboard hook, so the keyboard never enters this window -- a WPF handler only ever sees a key after
/// someone clicks into the preview. A raw low-level hook is the only place that always sees it first.
///
/// The hook exists only while this preview is on screen, and it only swallows a key when the foreground is
/// either this process or a file manager -- the windows a preview is opened from, and the ones whose selection
/// QuickLook follows. Everywhere else (a text editor, a browser) these keys pass straight through.
/// </summary>
internal sealed class GlobalKeys : IDisposable
{
    private const int WhKeyboardLl = 13;
    private const int WmKeyDown = 0x0100;
    private const int WmKeyUp = 0x0101;
    private const int WmSysKeyDown = 0x0104;
    private const int WmSysKeyUp = 0x0105;

    private const int VkReturn = 0x0D;
    private const int VkShift = 0x10;
    private const int VkControl = 0x11;
    private const int VkMenu = 0x12;
    private const int VkEscape = 0x1B;
    private const int VkConvert = 0x1C;
    private const int VkSpace = 0x20;
    private const int VkLeft = 0x25;
    private const int VkUp = 0x26;
    private const int VkRight = 0x27;
    private const int VkDown = 0x28;
    private const int VkLWin = 0x5B;
    private const int VkRWin = 0x5C;
    private const int VkF5 = 0x74;
    private const uint InputKeyboard = 1;
    private const uint KeyEventFKeyUp = 0x0002;
    private const ushort VkDigitOne = 0x31;
    private const ushort ScanDigitOne = 0x02;
    private const uint RepeatTimeoutMs = 1500u;
    private const uint GaRoot = 2u;

    private const ushort PrimaryLangChinese = 0x04;
    private const ushort PrimaryLangJapanese = 0x11;
    private const ushort SubLangNeutral = 0x00;
    private const ushort SubLangChineseSimplified = 0x02;
    private const ushort SubLangChineseSingapore = 0x04;

    /// <summary>
    /// Magic value stamped into dwExtraInfo for our own SendInput calls so WH_KEYBOARD_LL ignores them
    /// instead of re-entering shortcut/IME state machines.
    /// </summary>
    internal static readonly IntPtr SelfInjectedExtraInfo = new(0x5456_494D); // "TVIM"

    internal enum ImeSpaceAction
    {
        PostSpace = 0,
        SendDigitOne = 1,
        SendConvert = 2,
    }

    // The windows a QuickLook preview is normally driven from. QuickLook itself polls the selection of these
    // windows and follows it, which is why a swallowed key must not reach them.
    private static readonly HashSet<string> HostProcesses = new(StringComparer.OrdinalIgnoreCase)
    {
        "explorer", "Everything", "dopus", "MultiCommander", "Directory", "FreeCommander", "XYplorer", "TotalCMD",
        "TOTALCMD64", "FPilot", "FilePilot", "DeskBox", "IDMan",
    };

    private delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

    private readonly struct HeldKeyState
    {
        public readonly IntPtr Hwnd;
        public readonly uint LastTime;

        public HeldKeyState(IntPtr hwnd, uint lastTime)
        {
            Hwnd = hwnd;
            LastTime = lastTime;
        }
    }

    private readonly Func<bool> _onScreen;
    private readonly Func<bool> _measureActive;
    private readonly Func<bool> _editorActive;
    private readonly Func<bool> _editorDirty;
    private readonly Func<bool> _playbackActive;
    private readonly Func<bool> _recapActive;
    private readonly Func<bool> _textInputActive;
    private readonly Func<bool> _textComposing;
    private readonly Func<bool> _nativeModalActive;
    private readonly Action<string> _onKey;
    private readonly HookProc _callback; // held in a field: the GC must not collect the thunk the OS calls
    private readonly ManualResetEventSlim _ready = new(false);
    private readonly Dictionary<uint, bool> _hostPids = new();
    private readonly Dictionary<uint, string> _foregroundNames = new();
    private readonly Dictionary<int, HeldKeyState> _held = new();
    private readonly Dictionary<int, HeldKeyState> _guardedHeld = new();
    private readonly List<int> _staleKeys = new();
    private readonly uint _ownPid = (uint)Process.GetCurrentProcess().Id;

    private int _calls; // test harness only: how many keys the OS actually routed through the hook

    private enum SpaceSwallowState
    {
        None = 0,
        TextInput = 1,
        ImeCommit = 2,
        ImeConvert = 3,
        EditGuard = 4,
    }

    private enum ReturnSwallowState
    {
        None = 0,
        Modal = 1,
        TextInput = 2,
        EditGuard = 3,
        Intercepted = 4,
    }

    private enum EscapeSwallowState
    {
        None = 0,
        Modal = 1,
        Composing = 2,
        Guarded = 3,
    }

    private Thread? _thread;
    private Dispatcher? _dispatcher;
    private IntPtr _hook;
    private SpaceSwallowState _spaceSwallow;
    private IntPtr _spaceSwallowHwnd;
    private uint _spaceSwallowTime;
    private bool _spaceSwallowModal;
    private ReturnSwallowState _returnSwallow;
    private IntPtr _returnSwallowHwnd;
    private uint _returnSwallowTime;
    private EscapeSwallowState _escapeSwallow;
    private IntPtr _escapeSwallowHwnd;
    private uint _escapeSwallowTime;
    private volatile bool _disposed;
    private bool _inTestFilter;

    internal Func<IntPtr>? GetForegroundWindowForTest { get; set; }
    internal Func<IntPtr, bool>? IsOwnWindowForTest { get; set; }
    internal Func<IntPtr, bool>? IsHostWindowForTest { get; set; }
    internal Func<int, bool>? IsKeyDownForTest { get; set; }
    internal Func<IntPtr>? GetKeyboardLayoutForTest { get; set; }
    internal Action<uint, int, uint, bool, bool>? PostKeyForTest { get; set; }
    internal Action<Action>? QueueAsyncForTest { get; set; }
    internal Action<ushort, ushort, IntPtr>? SendInjectedKeyForTest { get; set; }

    /// <param name="onScreen">Asked on the hook thread: is there a preview to act on right now?</param>
    /// <param name="onKey">Called on the hook thread with a viewer key name. Must not block.</param>
    /// <param name="textInputActive">
    /// Asked on the hook thread: is a text field inside the page focused? A global hook sees the key before the
    /// WebView does, so without this a letter typed into the map-settings form would be swallowed as a shortcut.
    /// </param>
    public GlobalKeys(
        Func<bool> onScreen,
        Func<bool> measureActive,
        Func<bool> textInputActive,
        Action<string> onKey,
        Func<bool>? editorActive = null,
        Func<bool>? textComposing = null,
        Func<bool>? editorDirty = null,
        Func<bool>? nativeModalActive = null,
        Func<bool>? playbackActive = null,
        Func<bool>? recapActive = null)
    {
        _onScreen = onScreen;
        _measureActive = measureActive;
        _editorActive = editorActive ?? (() => false);
        _editorDirty = editorDirty ?? (() => false);
        _playbackActive = playbackActive ?? (() => false);
        _recapActive = recapActive ?? (() => false);
        _textInputActive = textInputActive;
        _textComposing = textComposing ?? (() => false);
        _nativeModalActive = nativeModalActive ?? (() => false);
        _onKey = onKey;
        _callback = Filter;
    }

    /// <summary>False when Windows refused the hook; the preview still works, the keys just stay with the host.</summary>
    public bool Installed { get; private set; }

    /// <summary>Test harness only: why the last candidate key was let through.</summary>
    internal string Reason { get; private set; } = "none";

    /// <summary>Test harness only: keys seen by the hook, whoever they were for.</summary>
    internal int Calls => _calls;

    private readonly object _stateGate = new();

    public void Start()
    {
        // Its own thread on purpose: the hook callback runs wherever the hook was installed, and the UI thread
        // is busy laying out four thousand track points exactly when a key arrives.
        _thread = new Thread(Pump) { IsBackground = true, Name = "TrailViewer keys" };
        _thread.Start();
        _ready.Wait(2000);
    }

    private void Pump()
    {
        lock (_stateGate)
        {
            if (_disposed)
            {
                _ready.Set();
                return;
            }
            _dispatcher = Dispatcher.CurrentDispatcher;
            _hook = SetWindowsHookEx(WhKeyboardLl, _callback, GetModuleHandle(null), 0);
            Installed = _hook != IntPtr.Zero;
        }
        _ready.Set();
        if (!Installed)
        {
            Trace("keyboard hook refused by Windows");
            return;
        }

        Dispatcher.Run(); // pumps the messages the hook is delivered through; ends on Dispose
        ReleaseHook();
    }

    internal static ImeSpaceAction ResolveImeSpaceAction(IntPtr hkl)
    {
        if (hkl == IntPtr.Zero)
            return ImeSpaceAction.PostSpace;

        var langId = (ushort)(unchecked((ulong)hkl.ToInt64()) & 0xFFFFu);
        var primary = (ushort)(langId & 0x03FFu);
        var sub = (ushort)((langId >> 10) & 0x003Fu);

        if (primary == PrimaryLangChinese
            && (sub == SubLangChineseSimplified || sub == SubLangChineseSingapore || sub == SubLangNeutral))
        {
            return ImeSpaceAction.SendDigitOne;
        }

        if (primary == PrimaryLangJapanese)
            return ImeSpaceAction.SendConvert;

        return ImeSpaceAction.PostSpace;
    }

    private IntPtr Filter(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code < 0)
            return Next(code, wParam, lParam);

        try
        {
            _calls++;
            var info = Marshal.PtrToStructure<KbdHook>(lParam);
            if (info.dwExtraInfo == SelfInjectedExtraInfo)
            {
                Reason = "self-injected";
                return Next(code, wParam, lParam);
            }

            var vk = (int)info.vkCode;
            var message = (int)wParam;
            var isKeyUp = message == WmKeyUp || message == WmSysKeyUp;
            var isKeyDown = message == WmKeyDown || message == WmSysKeyDown;
            var fg = GetForegroundHwnd();

            ReconcileLostKeyUps(vk);

            if (vk == VkSpace)
                return HandleSpace(code, wParam, lParam, info, fg, isKeyDown, isKeyUp);

            if (vk == VkReturn)
                return HandleReturn(code, wParam, lParam, info, fg, isKeyDown, isKeyUp);

            if (vk == VkEscape)
                return HandleEscape(code, wParam, lParam, info, fg, isKeyDown, isKeyUp);

            if (vk == VkLeft || vk == VkUp || vk == VkRight || vk == VkDown)
                return HandleEditGuardArrow(code, wParam, lParam, vk, info.time, fg, isKeyDown, isKeyUp);

            if (vk == VkF5)
                return HandleF5(code, wParam, lParam, info.time, fg, isKeyDown, isKeyUp);

            if (NativeModalActive())
            {
                if (isKeyUp)
                    _held.Remove(vk);
                Reason = "native-modal";
                return Next(code, wParam, lParam);
            }

            var name = NameOf(vk);
            if (name == null) // the common case: one comparison and back out
                return Next(code, wParam, lParam);

            if (isKeyUp)
            {
                _held.Remove(vk);
                return Next(code, wParam, lParam);
            }
            if (!isKeyDown)
                return Next(code, wParam, lParam);

            var control = Down(VkControl);
            var shift = Down(VkShift);
            var alt = Down(VkMenu);
            var win = Down(VkLWin) || Down(VkRWin);
            var plain = !control && !shift && !alt && !win;
            var zoomPlusShift = !control && shift && !alt && !win && vk == 0xBB;
            var editorOnlyKey = name == "1" || name == "2" || name == "4" || name == "5" || name == "6";
            var plainAction = (plain && name != "z") || zoomPlusShift;
            var measureHistory = control && !alt && !win && name == "z";
            var editorSave = control && !shift && !alt && !win && name == "s";
            var commandPalette = control && !shift && !alt && !win && name == "k";

            var canHandle = commandPalette
                ? (IsOnScreen() && HostIsForeground(fg))
                : ((plainAction || measureHistory || editorSave) && SafeOnScreen() && HostIsForeground(fg));
            if (!canHandle)
            {
                _held.Remove(vk);
                Reason = !plainAction && !measureHistory && !editorSave && !commandPalette ? "modifier"
                    : TextInputActive() ? "text-input"
                    : !IsOnScreen() ? "off-screen" : "foreground=" + ForegroundName(fg);
                return Next(code, wParam, lParam);
            }
            if (editorOnlyKey && !_editorActive())
            {
                _held.Remove(vk);
                Reason = "editor-inactive";
                return Next(code, wParam, lParam);
            }
            if (measureHistory && !_measureActive() && !_editorActive())
            {
                _held.Remove(vk);
                Reason = "measure-inactive";
                return Next(code, wParam, lParam);
            }
            if (editorSave && !_editorActive())
            {
                _held.Remove(vk);
                Reason = "editor-inactive";
                return Next(code, wParam, lParam);
            }

            // A held key repeats ~30 times a second; the page should see one press, not a flicker.
            if (_held.TryGetValue(vk, out var heldState))
            {
                if (heldState.Hwnd == fg && IsWithinRepeatWindow(heldState.LastTime, info.time))
                {
                    _held[vk] = new HeldKeyState(fg, info.time);
                    return (IntPtr)1; // a held key: swallowed, but it already did its job
                }
                _held.Remove(vk);
            }
            _held[vk] = new HeldKeyState(fg, info.time);

            var payload = commandPalette ? "ctrl+k"
                : editorSave ? "ctrl+s"
                : (measureHistory && shift ? "Z" : name);
            _onKey(payload);

            Reason = "swallowed";
            return (IntPtr)1; // no file switch, no typing into the file manager's list
        }
        catch (Exception ex)
        {
            Trace("key filter failed: " + ex.Message);
            return Next(code, wParam, lParam);
        }
    }

    private void ResetSpaceSwallow()
    {
        _spaceSwallow = SpaceSwallowState.None;
        _spaceSwallowHwnd = IntPtr.Zero;
        _spaceSwallowTime = 0;
        _spaceSwallowModal = false;
    }

    private void ResetReturnSwallow()
    {
        _returnSwallow = ReturnSwallowState.None;
        _returnSwallowHwnd = IntPtr.Zero;
        _returnSwallowTime = 0;
    }

    private void ResetEscapeSwallow()
    {
        _escapeSwallow = EscapeSwallowState.None;
        _escapeSwallowHwnd = IntPtr.Zero;
        _escapeSwallowTime = 0;
    }

    private void ReconcileLostKeyUps(int currentVk)
    {
        if (currentVk != VkSpace && _spaceSwallow != SpaceSwallowState.None && !Down(VkSpace))
            ResetSpaceSwallow();
        if (currentVk != VkReturn && _returnSwallow != ReturnSwallowState.None && !Down(VkReturn))
            ResetReturnSwallow();
        if (currentVk != VkEscape && _escapeSwallow != EscapeSwallowState.None && !Down(VkEscape))
            ResetEscapeSwallow();
        PruneStaleHeld(_guardedHeld, currentVk);
        PruneStaleHeld(_held, currentVk);
    }

    private void PruneStaleHeld(Dictionary<int, HeldKeyState> map, int currentVk)
    {
        if (map.Count == 0)
            return;
        _staleKeys.Clear();
        foreach (var vk in map.Keys)
        {
            if (vk != currentVk && !Down(vk))
                _staleKeys.Add(vk);
        }
        for (var i = 0; i < _staleKeys.Count; i++)
            map.Remove(_staleKeys[i]);
    }

    private static bool IsWithinRepeatWindow(uint previousTime, uint currentTime)
    {
        if (previousTime == 0 || currentTime == 0)
            return true;
        return unchecked(currentTime - previousTime) <= RepeatTimeoutMs;
    }

    private IntPtr HandleReturn(int code, IntPtr wParam, IntPtr lParam, KbdHook info, IntPtr fg, bool isKeyDown, bool isKeyUp)
    {
        if (isKeyUp)
        {
            if (_returnSwallow == ReturnSwallowState.None)
                return Next(code, wParam, lParam);

            var previous = _returnSwallow;
            var expectedHwnd = _returnSwallowHwnd;
            ResetReturnSwallow();

            var sameOwnWindow = IsOnScreen() && OwnWindowIsForeground(fg) && fg == expectedHwnd;
            switch (previous)
            {
                case ReturnSwallowState.Modal:
                    if (sameOwnWindow && NativeModalActive())
                    {
                        PostReturnKey(fg, (uint)WmKeyUp, info.scanCode, isKeyUp: true, isRepeat: false);
                        Reason = "modal-return-up";
                    }
                    else
                    {
                        Reason = "modal-return-up-suppressed";
                    }
                    return (IntPtr)1;

                case ReturnSwallowState.TextInput:
                    if (sameOwnWindow && !NativeModalActive() && TextInputActive())
                    {
                        PostReturnKey(fg, (uint)WmKeyUp, info.scanCode, isKeyUp: true, isRepeat: false);
                        Reason = "return-text-input-up";
                    }
                    else
                    {
                        Reason = "return-text-input-up-suppressed";
                    }
                    return (IntPtr)1;

                case ReturnSwallowState.EditGuard:
                    Reason = "edit-guard-blocked-up";
                    return (IntPtr)1;

                default:
                    Reason = "return-intercepted-up";
                    return (IntPtr)1;
            }
        }

        if (!isKeyDown)
            return Next(code, wParam, lParam);

        if (_returnSwallow != ReturnSwallowState.None)
        {
            var withinRepeat = IsWithinRepeatWindow(_returnSwallowTime, info.time);
            if (_returnSwallow == ReturnSwallowState.Modal)
            {
                if (IsOnScreen() && OwnWindowIsForeground(fg) && fg == _returnSwallowHwnd && NativeModalActive() && withinRepeat)
                {
                    _returnSwallowTime = info.time;
                    PostReturnKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: true);
                    Reason = "modal-return";
                    return (IntPtr)1;
                }
                if (IsOnScreen() && HostIsForeground(fg) && !NativeModalActive() && withinRepeat)
                {
                    _returnSwallowTime = info.time;
                    Reason = "modal-return-closed-repeat";
                    return (IntPtr)1;
                }
            }
            else if (_returnSwallow == ReturnSwallowState.TextInput)
            {
                if (IsOnScreen() && OwnWindowIsForeground(fg) && fg == _returnSwallowHwnd && withinRepeat)
                {
                    _returnSwallowTime = info.time;
                    if (!NativeModalActive() && TextInputActive())
                        PostReturnKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: true);
                    Reason = "return-text-input";
                    return (IntPtr)1;
                }
            }
            else if (IsOnScreen() && HostIsForeground(fg) && fg == _returnSwallowHwnd && !NativeModalActive() && withinRepeat)
            {
                _returnSwallowTime = info.time;
                Reason = _returnSwallow == ReturnSwallowState.EditGuard ? "edit-guard-blocked" : "return-intercepted";
                return (IntPtr)1;
            }

            // Cross-window or stale lost KeyUp: self-heal and evaluate fresh.
            ResetReturnSwallow();
        }

        var alt = Down(VkMenu);
        var win = Down(VkLWin) || Down(VkRWin);
        if (NativeModalActive())
        {
            if (!alt && !win && IsOnScreen() && OwnWindowIsForeground(fg))
            {
                _returnSwallow = ReturnSwallowState.Modal;
                _returnSwallowHwnd = fg;
                _returnSwallowTime = info.time;
                PostReturnKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: false);
                Reason = "modal-return";
                return (IntPtr)1;
            }
            Reason = "native-modal";
            return Next(code, wParam, lParam);
        }

        if (!alt && !win && TextInputActive() && IsOnScreen() && OwnWindowIsForeground(fg))
        {
            _returnSwallow = ReturnSwallowState.TextInput;
            _returnSwallowHwnd = fg;
            _returnSwallowTime = info.time;
            PostReturnKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: false);
            Reason = "return-text-input";
            return (IntPtr)1;
        }

        var control = Down(VkControl);
        var shift = Down(VkShift);
        if (!control && !shift && !alt && !win && IsOnScreen() && HostIsForeground(fg))
        {
            if (_editorActive())
            {
                _returnSwallow = ReturnSwallowState.EditGuard;
                _returnSwallowHwnd = fg;
                _returnSwallowTime = info.time;
                if (_editorDirty())
                    _onKey("edit-guard-blocked");
                Reason = "edit-guard-blocked";
                return (IntPtr)1;
            }

            _returnSwallow = ReturnSwallowState.Intercepted;
            _returnSwallowHwnd = fg;
            _returnSwallowTime = info.time;
            _onKey("enter");
            Reason = "return-intercepted";
            return (IntPtr)1;
        }

        return Next(code, wParam, lParam);
    }

    private IntPtr HandleEscape(int code, IntPtr wParam, IntPtr lParam, KbdHook info, IntPtr fg, bool isKeyDown, bool isKeyUp)
    {
        if (isKeyUp)
        {
            if (_escapeSwallow == EscapeSwallowState.None)
                return Next(code, wParam, lParam);

            var previous = _escapeSwallow;
            var expectedHwnd = _escapeSwallowHwnd;
            ResetEscapeSwallow();

            var sameOwnWindow = IsOnScreen() && OwnWindowIsForeground(fg) && fg == expectedHwnd;
            switch (previous)
            {
                case EscapeSwallowState.Modal:
                    if (sameOwnWindow && NativeModalActive())
                    {
                        PostEscapeKey(fg, (uint)WmKeyUp, info.scanCode, isKeyUp: true, isRepeat: false);
                        Reason = "modal-esc-up";
                    }
                    else
                    {
                        Reason = "modal-esc-up-suppressed";
                    }
                    return (IntPtr)1;

                case EscapeSwallowState.Composing:
                    if (sameOwnWindow && !NativeModalActive() && TextInputActive())
                    {
                        PostEscapeKey(fg, (uint)WmKeyUp, info.scanCode, isKeyUp: true, isRepeat: false);
                        Reason = "esc-ime-composing-up";
                    }
                    else
                    {
                        Reason = "esc-ime-composing-up-suppressed";
                    }
                    return (IntPtr)1;

                default:
                    Reason = "esc-guarded-up";
                    return (IntPtr)1;
            }
        }

        if (!isKeyDown)
            return Next(code, wParam, lParam);

        if (_escapeSwallow != EscapeSwallowState.None)
        {
            var withinRepeat = IsWithinRepeatWindow(_escapeSwallowTime, info.time);
            if (_escapeSwallow == EscapeSwallowState.Modal)
            {
                if (IsOnScreen() && OwnWindowIsForeground(fg) && fg == _escapeSwallowHwnd && NativeModalActive() && withinRepeat)
                {
                    _escapeSwallowTime = info.time;
                    PostEscapeKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: true);
                    Reason = "modal-esc";
                    return (IntPtr)1;
                }
                if (IsOnScreen() && HostIsForeground(fg) && !NativeModalActive() && withinRepeat)
                {
                    _escapeSwallowTime = info.time;
                    Reason = "modal-esc-closed-repeat";
                    return (IntPtr)1;
                }
            }
            else if (_escapeSwallow == EscapeSwallowState.Composing)
            {
                if (IsOnScreen() && OwnWindowIsForeground(fg) && fg == _escapeSwallowHwnd && withinRepeat)
                {
                    _escapeSwallowTime = info.time;
                    if (!NativeModalActive() && TextInputActive() && TextComposing())
                        PostEscapeKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: true);
                    Reason = "esc-ime-composing";
                    return (IntPtr)1;
                }
            }
            else if (IsOnScreen() && HostIsForeground(fg) && fg == _escapeSwallowHwnd && !NativeModalActive() && withinRepeat)
            {
                _escapeSwallowTime = info.time;
                Reason = "esc-guarded-repeat";
                return (IntPtr)1;
            }

            // Cross-window or stale lost KeyUp: self-heal and evaluate fresh.
            ResetEscapeSwallow();
        }

        var alt = Down(VkMenu);
        var win = Down(VkLWin) || Down(VkRWin);
        if (NativeModalActive())
        {
            if (!alt && !win && IsOnScreen() && OwnWindowIsForeground(fg))
            {
                _escapeSwallow = EscapeSwallowState.Modal;
                _escapeSwallowHwnd = fg;
                _escapeSwallowTime = info.time;
                PostEscapeKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: false);
                Reason = "modal-esc";
                return (IntPtr)1;
            }
            Reason = "native-modal";
            return Next(code, wParam, lParam);
        }

        var control = Down(VkControl);
        var shift = Down(VkShift);
        if (control || shift || alt || win || !IsOnScreen() || !HostIsForeground(fg))
            return Next(code, wParam, lParam);

        var dirtyEdit = _editorActive() && _editorDirty();
        var inText = TextInputActive() && OwnWindowIsForeground(fg);
        if (inText && TextComposing())
        {
            _escapeSwallow = EscapeSwallowState.Composing;
            _escapeSwallowHwnd = fg;
            _escapeSwallowTime = info.time;
            PostEscapeKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: false);
            Reason = "esc-ime-composing";
            return (IntPtr)1;
        }

        _escapeSwallow = EscapeSwallowState.Guarded;
        _escapeSwallowHwnd = fg;
        _escapeSwallowTime = info.time;
        if (dirtyEdit)
            _onKey("edit-guard-blocked");
        else
            _onKey("escape");
        Reason = dirtyEdit ? "edit-guard-blocked"
            : inText ? "esc-text-input-blocked"
            : _recapActive() ? "esc-recap-blocked"
            : _playbackActive() ? "esc-playback-blocked"
            : "esc-intercepted";
        return (IntPtr)1;
    }

    private IntPtr HandleEditGuardArrow(int code, IntPtr wParam, IntPtr lParam, int vk, uint time, IntPtr fg, bool isKeyDown, bool isKeyUp)
    {
        if (isKeyUp)
        {
            if (_guardedHeld.Remove(vk))
            {
                Reason = "edit-guard-blocked-up";
                return (IntPtr)1;
            }
            return Next(code, wParam, lParam);
        }

        if (!isKeyDown)
            return Next(code, wParam, lParam);

        if (_guardedHeld.TryGetValue(vk, out var heldState))
        {
            if (IsOnScreen() && HostIsForeground(fg) && !NativeModalActive()
                && heldState.Hwnd == fg && IsWithinRepeatWindow(heldState.LastTime, time))
            {
                _guardedHeld[vk] = new HeldKeyState(fg, time);
                Reason = "edit-guard-blocked";
                return (IntPtr)1;
            }
            _guardedHeld.Remove(vk);
        }

        if (NativeModalActive())
        {
            Reason = "native-modal";
            return Next(code, wParam, lParam);
        }

        var control = Down(VkControl);
        var shift = Down(VkShift);
        var alt = Down(VkMenu);
        var win = Down(VkLWin) || Down(VkRWin);
        var inText = TextInputActive() && OwnWindowIsForeground(fg);
        if (control || shift || alt || win || inText || !IsOnScreen() || !HostIsForeground(fg)
            || !_editorActive() || !_editorDirty())
        {
            return Next(code, wParam, lParam);
        }

        _guardedHeld[vk] = new HeldKeyState(fg, time);
        _onKey("edit-guard-blocked");
        Reason = "edit-guard-blocked";
        return (IntPtr)1;
    }

    private void PostReturnKey(IntPtr fg, uint message, uint scanCode, bool isKeyUp, bool isRepeat) =>
        PostKeyMessage(fg, message, VkReturn, scanCode, 0x1Cu, isKeyUp, isRepeat);

    private void PostEscapeKey(IntPtr fg, uint message, uint scanCode, bool isKeyUp, bool isRepeat) =>
        PostKeyMessage(fg, message, VkEscape, scanCode, 0x01u, isKeyUp, isRepeat);

    private IntPtr HandleF5(int code, IntPtr wParam, IntPtr lParam, uint time, IntPtr fg, bool isKeyDown, bool isKeyUp)
    {
        if (isKeyUp)
        {
            if (_guardedHeld.Remove(VkF5))
            {
                Reason = "f5-blocked-up";
                return (IntPtr)1;
            }
            return Next(code, wParam, lParam);
        }

        if (!isKeyDown)
            return Next(code, wParam, lParam);

        if (_guardedHeld.TryGetValue(VkF5, out var heldState))
        {
            if (IsOnScreen() && HostIsForeground(fg) && !NativeModalActive()
                && heldState.Hwnd == fg && IsWithinRepeatWindow(heldState.LastTime, time))
            {
                _guardedHeld[VkF5] = new HeldKeyState(fg, time);
                Reason = "f5-blocked";
                return (IntPtr)1;
            }
            _guardedHeld.Remove(VkF5);
        }

        if (NativeModalActive())
        {
            Reason = "native-modal";
            return Next(code, wParam, lParam);
        }

        var control = Down(VkControl);
        var shift = Down(VkShift);
        var alt = Down(VkMenu);
        var win = Down(VkLWin) || Down(VkRWin);
        if (control || shift || alt || win || !IsOnScreen() || !HostIsForeground(fg)
            || !_editorActive() || !_editorDirty())
        {
            return Next(code, wParam, lParam);
        }

        _guardedHeld[VkF5] = new HeldKeyState(fg, time);
        _onKey("f5-blocked");
        Reason = "f5-blocked";
        return (IntPtr)1;
    }

    private IntPtr HandleSpace(int code, IntPtr wParam, IntPtr lParam, KbdHook info, IntPtr fg, bool isKeyDown, bool isKeyUp)
    {
        if (isKeyUp)
        {
            if (_spaceSwallow == SpaceSwallowState.None)
                return Next(code, wParam, lParam);

            var previous = _spaceSwallow;
            var expectedHwnd = _spaceSwallowHwnd;
            var wasModal = _spaceSwallowModal;
            ResetSpaceSwallow();

            switch (previous)
            {
                case SpaceSwallowState.TextInput:
                    if (IsOnScreen() && OwnWindowIsForeground(fg) && fg == expectedHwnd
                        && NativeModalActive() == wasModal && TextInputActive())
                    {
                        PostSpaceKey(fg, (uint)WmKeyUp, info.scanCode, isKeyUp: true, isRepeat: false);
                        Reason = "space-text-input-up";
                    }
                    else
                    {
                        Reason = wasModal ? "modal-space-up-suppressed" : "space-text-input-up-suppressed";
                    }
                    return (IntPtr)1;

                case SpaceSwallowState.ImeCommit:
                    Reason = "space-ime-commit-up";
                    return (IntPtr)1;

                case SpaceSwallowState.ImeConvert:
                    Reason = "space-ime-convert-up";
                    return (IntPtr)1;

                default:
                    Reason = "edit-guard-blocked-up";
                    return (IntPtr)1;
            }
        }

        if (!isKeyDown)
            return Next(code, wParam, lParam);

        if (_spaceSwallow != SpaceSwallowState.None)
        {
            var withinRepeat = IsWithinRepeatWindow(_spaceSwallowTime, info.time);
            if (_spaceSwallow == SpaceSwallowState.EditGuard)
            {
                if (IsOnScreen() && HostIsForeground(fg) && fg == _spaceSwallowHwnd && !NativeModalActive() && withinRepeat)
                {
                    _spaceSwallowTime = info.time;
                    Reason = "edit-guard-blocked";
                    return (IntPtr)1;
                }
            }
            else if (_spaceSwallowModal && IsOnScreen() && HostIsForeground(fg) && !NativeModalActive() && withinRepeat)
            {
                _spaceSwallowTime = info.time;
                Reason = "modal-space-closed-repeat";
                return (IntPtr)1;
            }
            else if (IsOnScreen() && OwnWindowIsForeground(fg) && fg == _spaceSwallowHwnd && withinRepeat)
            {
                _spaceSwallowTime = info.time;
                if (_spaceSwallow == SpaceSwallowState.ImeCommit)
                {
                    Reason = "space-ime-commit-repeat";
                    return (IntPtr)1;
                }
                if (_spaceSwallow == SpaceSwallowState.ImeConvert)
                {
                    Reason = "space-ime-convert-repeat";
                    return (IntPtr)1;
                }
                if (NativeModalActive() == _spaceSwallowModal && TextInputActive())
                    PostSpaceKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: true);
                Reason = "space-text-input";
                return (IntPtr)1;
            }

            // Cross-window or stale lost KeyUp: self-heal and evaluate fresh.
            ResetSpaceSwallow();
        }

        var control = Down(VkControl);
        var shift = Down(VkShift);
        var alt = Down(VkMenu);
        var win = Down(VkLWin) || Down(VkRWin);
        var modal = NativeModalActive();
        var inText = TextInputActive() && OwnWindowIsForeground(fg);

        if (!modal && !inText && !control && !shift && !alt && !win
            && IsOnScreen() && HostIsForeground(fg) && _editorActive())
        {
            _spaceSwallow = SpaceSwallowState.EditGuard;
            _spaceSwallowHwnd = fg;
            _spaceSwallowTime = info.time;
            _spaceSwallowModal = false;
            if (_editorDirty())
                _onKey("edit-guard-blocked");
            Reason = "edit-guard-blocked";
            return (IntPtr)1;
        }

        if (alt || win || !inText || !IsOnScreen())
            return Next(code, wParam, lParam);

        if (!control && !shift && TextComposing())
        {
            var action = ResolveImeSpaceAction(ActiveKeyboardLayout(fg));
            if (action == ImeSpaceAction.SendDigitOne)
            {
                _spaceSwallow = SpaceSwallowState.ImeCommit;
                _spaceSwallowHwnd = fg;
                _spaceSwallowTime = info.time;
                _spaceSwallowModal = modal;
                QueueImeInjection(ImeSpaceAction.SendDigitOne, fg, modal);
                Reason = "space-ime-commit";
                return (IntPtr)1;
            }
            if (action == ImeSpaceAction.SendConvert)
            {
                _spaceSwallow = SpaceSwallowState.ImeConvert;
                _spaceSwallowHwnd = fg;
                _spaceSwallowTime = info.time;
                _spaceSwallowModal = modal;
                QueueImeInjection(ImeSpaceAction.SendConvert, fg, modal);
                Reason = "space-ime-convert";
                return (IntPtr)1;
            }

            _spaceSwallow = SpaceSwallowState.TextInput;
            _spaceSwallowHwnd = fg;
            _spaceSwallowTime = info.time;
            _spaceSwallowModal = modal;
            PostSpaceKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: false);
            Reason = "space-ime-post-space";
            return (IntPtr)1;
        }

        _spaceSwallow = SpaceSwallowState.TextInput;
        _spaceSwallowHwnd = fg;
        _spaceSwallowTime = info.time;
        _spaceSwallowModal = modal;
        PostSpaceKey(fg, (uint)WmKeyDown, info.scanCode, isKeyUp: false, isRepeat: false);
        Reason = "space-text-input";
        return (IntPtr)1;
    }

    private bool TextComposing()
    {
        try
        {
            return _textComposing != null && _textComposing();
        }
        catch
        {
            return false;
        }
    }

    private bool NativeModalActive()
    {
        try
        {
            return _nativeModalActive != null && _nativeModalActive();
        }
        catch
        {
            return false;
        }
    }

    private bool CanExecuteAsyncImeInjection(
        ImeSpaceAction expectedAction,
        IntPtr expectedForegroundHwnd,
        bool expectedNativeModal)
    {
        if (_disposed)
            return false;
        if (Down(VkControl) || Down(VkShift) || Down(VkMenu) || Down(VkLWin) || Down(VkRWin))
            return false;
        var fg = GetForegroundHwnd();
        if (!IsOnScreen() || !OwnWindowIsForeground(fg))
            return false;
        if (expectedForegroundHwnd != IntPtr.Zero && fg != expectedForegroundHwnd)
            return false;
        if (NativeModalActive() != expectedNativeModal)
            return false;
        if (!TextInputActive() || !TextComposing())
            return false;
        return ResolveImeSpaceAction(ActiveKeyboardLayout(fg)) == expectedAction;
    }

    private void QueueImeInjection(ImeSpaceAction action, IntPtr expectedForegroundHwnd, bool expectedNativeModal)
    {
        Action work = () =>
        {
            try
            {
                if (!CanExecuteAsyncImeInjection(action, expectedForegroundHwnd, expectedNativeModal))
                    return;

                if (action == ImeSpaceAction.SendDigitOne)
                    SendInjectedVirtualKey(VkDigitOne, ScanDigitOne);
                else if (action == ImeSpaceAction.SendConvert)
                    SendInjectedVirtualKey(VkConvert, 0);
            }
            catch (Exception ex)
            {
                Trace("async IME injection failed: " + ex.Message);
            }
        };

        if (QueueAsyncForTest != null)
            QueueAsyncForTest(work);
        else
            ThreadPool.QueueUserWorkItem(_ => work());
    }

    private void SendInjectedVirtualKey(ushort vk, ushort scanCode)
    {
        if (SendInjectedKeyForTest != null)
        {
            SendInjectedKeyForTest(vk, scanCode, SelfInjectedExtraInfo);
            return;
        }

        var inputs = new[]
        {
            new Input
            {
                type = InputKeyboard,
                u = new InputUnion
                {
                    ki = new KeybdInput
                    {
                        wVk = vk,
                        wScan = scanCode,
                        dwExtraInfo = SelfInjectedExtraInfo,
                    },
                },
            },
            new Input
            {
                type = InputKeyboard,
                u = new InputUnion
                {
                    ki = new KeybdInput
                    {
                        wVk = vk,
                        wScan = scanCode,
                        dwFlags = KeyEventFKeyUp,
                        dwExtraInfo = SelfInjectedExtraInfo,
                    },
                },
            },
        };
        SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<Input>());
    }

    private void PostSpaceKey(IntPtr fg, uint message, uint scanCode, bool isKeyUp, bool isRepeat) =>
        PostKeyMessage(fg, message, VkSpace, scanCode, 0x39u, isKeyUp, isRepeat);

    private void PostKeyMessage(IntPtr fg, uint message, int vk, uint scanCode, uint defaultScanCode, bool isKeyUp, bool isRepeat)
    {
        var sc = scanCode != 0 ? (scanCode & 0xFFu) : defaultScanCode;
        if (PostKeyForTest != null)
        {
            PostKeyForTest(message, vk, sc, isKeyUp, isRepeat);
            return;
        }
        var target = FocusedWindowOf(fg);
        if (target == IntPtr.Zero)
            return;
        PostMessage(target, message, (IntPtr)vk, MakeKeyLParam(sc, isKeyUp, isRepeat));
    }

    private IntPtr ActiveKeyboardLayout(IntPtr fg)
    {
        if (GetKeyboardLayoutForTest != null)
            return GetKeyboardLayoutForTest();
        if (fg == IntPtr.Zero)
            return IntPtr.Zero;

        var focused = FocusedWindowOf(fg);
        if (focused != IntPtr.Zero && focused != fg)
        {
            var focusThreadId = GetWindowThreadProcessId(focused, out _);
            if (focusThreadId != 0)
            {
                var focusHkl = GetKeyboardLayout(focusThreadId);
                if (focusHkl != IntPtr.Zero)
                    return focusHkl;
            }
        }

        var fgThreadId = GetWindowThreadProcessId(fg, out _);
        if (fgThreadId != 0)
        {
            var fgHkl = GetKeyboardLayout(fgThreadId);
            if (fgHkl != IntPtr.Zero)
                return fgHkl;
        }

        return IntPtr.Zero;
    }

    private IntPtr GetForegroundHwnd() =>
        GetForegroundWindowForTest != null ? GetForegroundWindowForTest() : GetForegroundWindow();

    private static IntPtr FocusedWindowOf(IntPtr fg)
    {
        if (fg == IntPtr.Zero)
            return IntPtr.Zero;
        var threadId = GetWindowThreadProcessId(fg, out _);
        if (threadId != 0)
        {
            var gui = new GuiThreadInfo { cbSize = Marshal.SizeOf<GuiThreadInfo>() };
            if (GetGUIThreadInfo(threadId, ref gui) && gui.hwndFocus != IntPtr.Zero)
                return gui.hwndFocus;
        }
        var activeGui = new GuiThreadInfo { cbSize = Marshal.SizeOf<GuiThreadInfo>() };
        if (GetGUIThreadInfo(0, ref activeGui) && activeGui.hwndFocus != IntPtr.Zero
            && (activeGui.hwndFocus == fg || GetAncestor(activeGui.hwndFocus, GaRoot) == fg))
        {
            return activeGui.hwndFocus;
        }
        return fg;
    }

    private static IntPtr MakeKeyLParam(uint scanCode, bool isKeyUp, bool isRepeat)
    {
        var sc = scanCode != 0 ? (scanCode & 0xFFu) : 0x39u;
        uint value = 1u | (sc << 16);
        if (isRepeat || isKeyUp)
            value |= 1u << 30;
        if (isKeyUp)
            value |= 1u << 31;
        return IntPtr.Size == 8 ? new IntPtr((long)value) : new IntPtr(unchecked((int)value));
    }

    private bool IsOnScreen()
    {
        try
        {
            return _onScreen();
        }
        catch
        {
            return false;
        }
    }

    private bool SafeOnScreen()
    {
        // A focused text field owns every letter: let the key through so the page can type it.
        if (TextInputActive())
            return false;
        return IsOnScreen();
    }

    private bool OwnWindowIsForeground(IntPtr hwnd)
    {
        if (hwnd == IntPtr.Zero)
            return false;
        if (IsOwnWindowForTest != null)
            return IsOwnWindowForTest(hwnd);
        GetWindowThreadProcessId(hwnd, out var pid);
        return pid == _ownPid;
    }

    private bool TextInputActive()
    {
        try
        {
            return _textInputActive != null && _textInputActive();
        }
        catch
        {
            return false;
        }
    }

    private bool HostIsForeground(IntPtr hwnd)
    {
        if (hwnd == IntPtr.Zero)
            return false;
        if (IsHostWindowForTest != null)
            return IsHostWindowForTest(hwnd);
        if (IsOwnWindowForTest != null && IsOwnWindowForTest(hwnd))
            return true;
        GetWindowThreadProcessId(hwnd, out var pid);
        if (pid == _ownPid)
            return true; // this preview has the keyboard itself
        return IsHostProcess(pid);
    }

    private int _pidCacheResetTick = Environment.TickCount;

    private void MaybeExpirePidCaches()
    {
        var now = Environment.TickCount;
        if (unchecked(now - _pidCacheResetTick) > 60_000)
        {
            _foregroundNames.Clear();
            _hostPids.Clear();
            _pidCacheResetTick = now;
        }
    }

    private static string? TryGetProcessName(uint pid)
    {
        if (pid == 0) return null;
        var handle = OpenProcess(ProcessQueryLimitedInformation, false, pid);
        if (handle == IntPtr.Zero)
            return null;
        try
        {
            var sb = new System.Text.StringBuilder(260);
            var len = (uint)sb.Capacity;
            if (!QueryFullProcessImageName(handle, 0, sb, ref len) || len == 0)
                return null;
            return System.IO.Path.GetFileNameWithoutExtension(sb.ToString(0, (int)len));
        }
        finally
        {
            CloseHandle(handle);
        }
    }

    private string ForegroundName(IntPtr hwnd)
    {
        MaybeExpirePidCaches();
        if (hwnd == IntPtr.Zero)
            return "none";
        if (GetForegroundWindowForTest != null)
            return "hwnd" + hwnd.ToInt64();
        GetWindowThreadProcessId(hwnd, out var pid);
        if (_foregroundNames.TryGetValue(pid, out var cached))
            return cached;
        var name = TryGetProcessName(pid) ?? ("pid" + pid);
        if (_foregroundNames.Count > 32)
            _foregroundNames.Clear();
        _foregroundNames[pid] = name;
        return name;
    }

    private bool IsHostProcess(uint pid)
    {
        MaybeExpirePidCaches();
        if (_hostPids.TryGetValue(pid, out var known))
            return known;

        var name = TryGetProcessName(pid);
        var host = !string.IsNullOrEmpty(name) && HostProcesses.Contains(name!);

        if (_hostPids.Count > 32) // a long session should not grow a map forever
            _hostPids.Clear();
        _hostPids[pid] = host;
        return host;
    }

    private bool Down(int vk) =>
        IsKeyDownForTest != null ? IsKeyDownForTest(vk) : (GetAsyncKeyState(vk) & 0x8000) != 0;

    private static string? NameOf(int vk) => vk switch
    {
        0x31 => "1",
        0x32 => "2",
        0x33 => "3",
        0x34 => "4",
        0x35 => "5",
        0x36 => "6",
        0x43 => "c",
        0x45 => "e",
        0x48 => "h",
        0x4A => "j",
        0x4B => "k",
        0x4C => "l",
        0x4D => "m",
        0x50 => "p",
        0x51 => "q",
        0x53 => "s",
        0x54 => "t",
        0x57 => "w",
        0x58 => "x",
        0x5A => "z",
        0x6B => "+",
        0x6D => "-",
        0xBB => "+",
        0xBD => "-",
        0xDB => "[",
        0xDD => "]",
        _ => null,
    };

    private IntPtr Next(int code, IntPtr wParam, IntPtr lParam) =>
        _inTestFilter ? IntPtr.Zero : CallNextHookEx(IntPtr.Zero, code, wParam, lParam);

    /// <summary>Test harness only: push a key through the same filter the OS uses, without touching the input queue.</summary>
    internal bool HandleForTest(
        int vk,
        bool keyUp,
        uint scanCode = 0,
        uint time = 0,
        IntPtr extraInfo = default,
        uint flags = 0,
        bool sysKey = false)
    {
        var size = Marshal.SizeOf<KbdHook>();
        var buffer = Marshal.AllocHGlobal(size);
        var prevInTest = _inTestFilter;
        _inTestFilter = true;
        try
        {
            Marshal.StructureToPtr(new KbdHook
            {
                vkCode = (uint)vk,
                scanCode = scanCode,
                flags = flags,
                time = time,
                dwExtraInfo = extraInfo,
            }, buffer, false);
            var message = (IntPtr)(keyUp
                ? (sysKey ? WmSysKeyUp : WmKeyUp)
                : (sysKey ? WmSysKeyDown : WmKeyDown));
            return Filter(0, message, buffer) != IntPtr.Zero;
        }
        finally
        {
            _inTestFilter = prevInTest;
            Marshal.FreeHGlobal(buffer);
        }
    }

    private static void Trace(string message) => TrailViewerPanel.Trace("[keys] " + message);

    private void ReleaseHook()
    {
        var hook = Interlocked.Exchange(ref _hook, IntPtr.Zero);
        if (hook != IntPtr.Zero)
            UnhookWindowsHookEx(hook);
    }

    public void Dispose()
    {
        Dispatcher? dispatcher;
        lock (_stateGate)
        {
            if (_disposed)
                return;
            _disposed = true;
            dispatcher = _dispatcher;
        }
        try
        {
            // Unhook on the thread that installed the hook, before its dispatcher stops. Clearing the handle
            // from the UI thread after a short timeout could otherwise lose the only reference to a live global
            // hook while the callback thread was still winding down.
            dispatcher?.BeginInvoke(new Action(() =>
            {
                ReleaseHook();
                dispatcher.InvokeShutdown();
            }));
        }
        catch (Exception ex) when (ex is InvalidOperationException or ObjectDisposedException
            or System.Threading.Tasks.TaskCanceledException)
        {
            // Already shut down.
        }

        var stopped = _thread == null || _thread.Join(250);
        if (stopped)
            _ready.Dispose();
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KbdHook
    {
        public uint vkCode;
        public uint scanCode;
        public uint flags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct GuiThreadInfo
    {
        public int cbSize;
        public int flags;
        public IntPtr hwndActive;
        public IntPtr hwndFocus;
        public IntPtr hwndCapture;
        public IntPtr hwndMenuOwner;
        public IntPtr hwndMoveSize;
        public IntPtr hwndCaret;
        public Rect rcCaret;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, HookProc callback, IntPtr module, uint threadId);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnhookWindowsHookEx(IntPtr hook);

    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetModuleHandle(string? moduleName);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

    [DllImport("user32.dll")]
    private static extern bool GetGUIThreadInfo(uint idThread, ref GuiThreadInfo lpgui);

    [DllImport("user32.dll")]
    private static extern IntPtr GetAncestor(IntPtr hwnd, uint gaFlags);

    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        public uint type;
        public InputUnion u;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public MouseInput mi;
        [FieldOffset(0)] public KeybdInput ki;
        [FieldOffset(0)] public HardwareInput hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInput
    {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KeybdInput
    {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HardwareInput
    {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, Input[] pInputs, int cbSize);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    private const uint ProcessQueryLimitedInformation = 0x1000;

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool QueryFullProcessImageName(
        IntPtr hProcess, uint dwFlags, System.Text.StringBuilder lpExeName, ref uint lpdwSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vk);

    [DllImport("user32.dll")]
    private static extern IntPtr GetKeyboardLayout(uint idThread);
}
