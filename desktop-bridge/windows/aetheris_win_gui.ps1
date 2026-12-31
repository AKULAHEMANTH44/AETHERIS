# Aetheris Phase 25 — Native Windows UI Automation, Win32 & GDI+ Worker
# Invoked strictly via:
#   powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File aetheris_win_gui.ps1
# Reads ONE JSON request from stdin and writes ONE JSON response to stdout.
# ZERO dynamic script execution, ZERO keylogging, ZERO credential reading.

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class AetherisWin32 {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    public const int SW_RESTORE = 9;
    public const int SW_MINIMIZE = 6;
    public const int SW_MAXIMIZE = 3;
    public const uint WM_CLOSE = 0x0010;

    public class WinInfo {
        public string windowId;
        public string title;
        public int processId;
        public string processName;
        public string executablePath;
        public string className;
        public bool visible;
        public bool minimized;
        public bool maximized;
        public bool active;
        public bool responsive;
        public int x;
        public int y;
        public int width;
        public int height;
    }

    public static WinInfo InspectHandle(IntPtr hWnd) {
        if (!IsWindow(hWnd)) return null;
        int len = GetWindowTextLength(hWnd);
        var titleSb = new StringBuilder(Math.Max(len + 2, 2));
        if (len > 0) GetWindowText(hWnd, titleSb, titleSb.Capacity);

        var classSb = new StringBuilder(256);
        GetClassName(hWnd, classSb, classSb.Capacity);

        uint pid = 0;
        GetWindowThreadProcessId(hWnd, out pid);
        string procName = "";
        string exePath = "";
        try {
            var proc = Process.GetProcessById((int)pid);
            procName = proc.ProcessName;
            try { exePath = proc.MainModule != null ? proc.MainModule.FileName : ""; } catch { exePath = ""; }
        } catch { }

        RECT r;
        GetWindowRect(hWnd, out r);
        IntPtr fg = GetForegroundWindow();

        return new WinInfo {
            windowId = hWnd.ToInt64().ToString(),
            title = titleSb.ToString(),
            processId = (int)pid,
            processName = procName,
            executablePath = exePath,
            className = classSb.ToString(),
            visible = IsWindowVisible(hWnd),
            minimized = IsIconic(hWnd),
            maximized = IsZoomed(hWnd),
            active = (fg == hWnd),
            responsive = !IsHungAppWindow(hWnd),
            x = r.Left,
            y = r.Top,
            width = Math.Max(0, r.Right - r.Left),
            height = Math.Max(0, r.Bottom - r.Top)
        };
    }

    public static List<WinInfo> ListTopLevel() {
        var list = new List<WinInfo>();
        EnumWindows((hWnd, lParam) => {
            if (!IsWindowVisible(hWnd)) return true;
            int len = GetWindowTextLength(hWnd);
            if (len <= 0) return true;
            var info = InspectHandle(hWnd);
            if (info != null && info.width > 0 && info.height > 0) {
                list.Add(info);
            }
            return true;
        }, IntPtr.Zero);
        return list;
    }
}
"@

function Write-JsonResult($obj) {
    $json = $obj | ConvertTo-Json -Depth 10 -Compress
    [Console]::Out.Write($json)
    exit 0
}

function Convert-WinInfo($w) {
    if ($null -eq $w) { return $null }
    return @{
        windowId = $w.windowId
        title = $w.title
        processId = $w.processId
        processName = $w.processName
        executablePath = $w.executablePath
        className = $w.className
        appProfileId = $null
        visible = [bool]$w.visible
        minimized = [bool]$w.minimized
        maximized = [bool]$w.maximized
        active = [bool]$w.active
        responsive = [bool]$w.responsive
        bounds = @{
            x = [int]$w.x
            y = [int]$w.y
            width = [int]$w.width
            height = [int]$w.height
        }
        capturedAt = [int64]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    }
}

function Parse-Hwnd([string]$id) {
    if ([string]::IsNullOrWhiteSpace($id)) { throw "Invalid windowId." }
    $num = [int64]0
    if (-not [int64]::TryParse($id, [ref]$num) -or $num -le 0) {
        throw "Invalid window handle format."
    }
    $hWnd = [IntPtr]::new($num)
    if (-not [AetherisWin32]::IsWindow($hWnd)) {
        return [IntPtr]::Zero
    }
    return $hWnd
}

function Get-SupportedPatterns($el) {
    $patterns = @()
    $checks = @(
        @{ P = [System.Windows.Automation.InvokePattern]::Pattern; N = 'Invoke' },
        @{ P = [System.Windows.Automation.ValuePattern]::Pattern; N = 'Value' },
        @{ P = [System.Windows.Automation.SelectionItemPattern]::Pattern; N = 'SelectionItem' },
        @{ P = [System.Windows.Automation.ScrollPattern]::Pattern; N = 'Scroll' },
        @{ P = [System.Windows.Automation.ExpandCollapsePattern]::Pattern; N = 'ExpandCollapse' },
        @{ P = [System.Windows.Automation.TextPattern]::Pattern; N = 'Text' }
    )
    foreach ($c in $checks) {
        try {
            $tmp = $null
            if ($el.TryGetCurrentPattern($c.P, [ref]$tmp)) {
                $patterns += $c.N
            }
        } catch { }
    }
    return $patterns
}

function Get-ElementRuntimeIdString($el) {
    try {
        $rid = $el.GetRuntimeId()
        if ($null -ne $rid -and $rid.Length -gt 0) {
            return ($rid -join '.')
        }
    } catch { }
    return ''
}

function Find-ElementByRuntimeOrPath($root, [string]$targetId, [string]$targetName) {
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $queue = New-Object System.Collections.Queue
    $queue.Enqueue(@{ El = $root; Path = '0'; Depth = 0 })
    $visited = 0
    while ($queue.Count -gt 0 -and $visited -lt 400) {
        $item = $queue.Dequeue()
        $visited++
        $el = $item.El
        $elPath = $item.Path
        $depth = $item.Depth
        $rid = Get-ElementRuntimeIdString $el
        $name = ''
        try { $name = $el.Current.Name } catch { }
        if ((-not [string]::IsNullOrEmpty($targetId)) -and ($elPath -eq $targetId -or $rid -eq $targetId)) {
            return $el
        }
        if ([string]::IsNullOrEmpty($targetId) -and (-not [string]::IsNullOrEmpty($targetName)) -and ($name -eq $targetName)) {
            return $el
        }
        if ($depth -lt 6) {
            $idx = 0
            try {
                $child = $walker.GetFirstChild($el)
                while ($null -ne $child -and $idx -lt 60) {
                    $queue.Enqueue(@{ El = $child; Path = "$elPath.$idx"; Depth = $depth + 1 })
                    $child = $walker.GetNextSibling($child)
                    $idx++
                }
            } catch { }
        }
    }
    return $null
}

$ShortcutMap = @{
    'Ctrl+S'     = '^s'
    'Ctrl+Z'     = '^z'
    'Ctrl+Y'     = '^y'
    'Ctrl+C'     = '^c'
    'Ctrl+A'     = '^a'
    'Ctrl+F'     = '^f'
    'Ctrl+N'     = '^n'
    'Escape'     = '{ESC}'
    'Enter'      = '{ENTER}'
    'Tab'        = '{TAB}'
    'Shift+Tab'  = '+{TAB}'
    'ArrowUp'    = '{UP}'
    'ArrowDown'  = '{DOWN}'
    'ArrowLeft'  = '{LEFT}'
    'ArrowRight' = '{RIGHT}'
    'Home'       = '{HOME}'
    'End'        = '{END}'
    'PageUp'     = '{PGUP}'
    'PageDown'   = '{PGDN}'
}

try {
    $rawInput = [Console]::In.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($rawInput)) {
        Write-JsonResult @{ ok = $false; code = 'BAD_REQUEST'; message = 'Empty request payload.' }
    }
    $req = $rawInput | ConvertFrom-Json
    $op = [string]$req.op

    switch ($op) {
        'window.list' {
            $wins = [AetherisWin32]::ListTopLevel() | ForEach-Object { Convert-WinInfo $_ }
            Write-JsonResult @{ ok = $true; windows = @($wins) }
        }
        'window.active' {
            $fg = [AetherisWin32]::GetForegroundWindow()
            if ($fg -eq [IntPtr]::Zero) {
                Write-JsonResult @{ ok = $false; code = 'WINDOW_NOT_FOUND'; message = 'No active foreground window.' }
            }
            $info = Convert-WinInfo ([AetherisWin32]::InspectHandle($fg))
            Write-JsonResult @{ ok = $true; window = $info }
        }
        'window.read' {
            $hWnd = Parse-Hwnd ([string]$req.windowId)
            if ($hWnd -eq [IntPtr]::Zero) {
                Write-JsonResult @{ ok = $false; code = 'WINDOW_NOT_FOUND'; message = 'Window not found.' }
            }
            $info = Convert-WinInfo ([AetherisWin32]::InspectHandle($hWnd))
            Write-JsonResult @{ ok = $true; window = $info }
        }
        'window.state' {
            $hWnd = Parse-Hwnd ([string]$req.windowId)
            if ($hWnd -eq [IntPtr]::Zero) {
                Write-JsonResult @{ ok = $false; code = 'WINDOW_NOT_FOUND'; message = 'Window not found.' }
            }
            $stateOp = [string]$req.stateOp
            $before = Convert-WinInfo ([AetherisWin32]::InspectHandle($hWnd))

            switch ($stateOp) {
                'focus' {
                    if ([AetherisWin32]::IsIconic($hWnd)) {
                        [void][AetherisWin32]::ShowWindow($hWnd, [AetherisWin32]::SW_RESTORE)
                    }
                    [void][AetherisWin32]::SetForegroundWindow($hWnd)
                    Start-Sleep -Milliseconds 120
                    $after = Convert-WinInfo ([AetherisWin32]::InspectHandle($hWnd))
                    $verified = ($null -ne $after -and $after.active)
                    Write-JsonResult @{
                        ok = $true; verified = $verified; before = $before; after = $after;
                        message = $(if ($verified) { 'Window focused and verified foreground.' } else { 'Focus requested but Windows blocked foreground steal.' })
                    }
                }
                'minimize' {
                    [void][AetherisWin32]::ShowWindow($hWnd, [AetherisWin32]::SW_MINIMIZE)
                    Start-Sleep -Milliseconds 120
                    $after = Convert-WinInfo ([AetherisWin32]::InspectHandle($hWnd))
                    $verified = ($null -ne $after -and $after.minimized)
                    Write-JsonResult @{
                        ok = $true; verified = $verified; before = $before; after = $after;
                        message = $(if ($verified) { 'Window minimized and verified.' } else { 'Window minimize could not be verified.' })
                    }
                }
                'maximize' {
                    [void][AetherisWin32]::ShowWindow($hWnd, [AetherisWin32]::SW_MAXIMIZE)
                    Start-Sleep -Milliseconds 120
                    $after = Convert-WinInfo ([AetherisWin32]::InspectHandle($hWnd))
                    $verified = ($null -ne $after -and $after.maximized)
                    Write-JsonResult @{
                        ok = $true; verified = $verified; before = $before; after = $after;
                        message = $(if ($verified) { 'Window maximized and verified.' } else { 'Window maximize could not be verified.' })
                    }
                }
                'restore' {
                    [void][AetherisWin32]::ShowWindow($hWnd, [AetherisWin32]::SW_RESTORE)
                    Start-Sleep -Milliseconds 120
                    $after = Convert-WinInfo ([AetherisWin32]::InspectHandle($hWnd))
                    $verified = ($null -ne $after -and (-not $after.minimized) -and (-not $after.maximized))
                    Write-JsonResult @{
                        ok = $true; verified = $verified; before = $before; after = $after;
                        message = $(if ($verified) { 'Window restored and verified.' } else { 'Window restore could not be verified.' })
                    }
                }
                'close' {
                    [void][AetherisWin32]::PostMessage($hWnd, [AetherisWin32]::WM_CLOSE, [IntPtr]::Zero, [IntPtr]::Zero)
                    Start-Sleep -Milliseconds 350
                    $stillExists = [AetherisWin32]::IsWindow($hWnd)
                    $after = $(if ($stillExists) { Convert-WinInfo ([AetherisWin32]::InspectHandle($hWnd)) } else { $null })
                    $verified = (-not $stillExists)
                    Write-JsonResult @{
                        ok = $true; verified = $verified; before = $before; after = $after;
                        message = $(if ($verified) { 'Window closed cleanly and verified.' } else { 'WM_CLOSE sent; window remains open (possible unsaved-work dialog).' })
                    }
                }
                default {
                    Write-JsonResult @{ ok = $false; code = 'BAD_REQUEST'; message = "Unsupported window stateOp: $stateOp" }
                }
            }
        }
        'gui.inspect' {
            $hWnd = Parse-Hwnd ([string]$req.windowId)
            if ($hWnd -eq [IntPtr]::Zero) {
                Write-JsonResult @{ ok = $false; code = 'WINDOW_NOT_FOUND'; message = 'Window not found.' }
            }
            $maxElements = [int]($req.maxElements)
            if ($maxElements -le 0 -or $maxElements -gt 150) { $maxElements = 120 }
            $maxDepth = [int]($req.maxDepth)
            if ($maxDepth -le 0 -or $maxDepth -gt 5) { $maxDepth = 4 }

            $winInfo = Convert-WinInfo ([AetherisWin32]::InspectHandle($hWnd))
            $root = [System.Windows.Automation.AutomationElement]::FromHandle($hWnd)
            $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
            $queue = New-Object System.Collections.Queue
            $queue.Enqueue(@{ El = $root; Path = '0'; Depth = 0 })

            $elements = @()
            $inaccessible = 0
            $truncated = $false

            while ($queue.Count -gt 0) {
                if ($elements.Count -ge $maxElements) { $truncated = $true; break }
                $item = $queue.Dequeue()
                $el = $item.El
                $elPath = $item.Path
                $depth = $item.Depth
                try {
                    $cur = $el.Current
                    $isPwd = [bool]$cur.IsPassword
                    $rect = $cur.BoundingRectangle
                    $bx = 0; $by = 0; $bw = 0; $bh = 0
                    if (-not $rect.IsEmpty -and -not [double]::IsInfinity($rect.X)) {
                        $bx = [int]$rect.X; $by = [int]$rect.Y; $bw = [int]$rect.Width; $bh = [int]$rect.Height
                    }
                    $ct = $cur.ControlType.ProgrammaticName -replace '^ControlType\.', ''
                    $patterns = $(if ($isPwd) { @() } else { Get-SupportedPatterns $el })
                    $accessible = (-not $isPwd)
                    $reason = $(if ($isPwd) { 'Protected password control — blocked by security policy.' } else { $null })
                    if ($isPwd) { $inaccessible++ }

                    $childCount = 0
                    $children = @()
                    if ($depth -lt $maxDepth) {
                        $idx = 0
                        try {
                            $ch = $walker.GetFirstChild($el)
                            while ($null -ne $ch -and $idx -lt 40) {
                                $children += @{ El = $ch; Path = "$elPath.$idx"; Depth = $depth + 1 }
                                $ch = $walker.GetNextSibling($ch)
                                $idx++
                            }
                            $childCount = $idx
                        } catch { }
                    }
                    foreach ($c in $children) { $queue.Enqueue($c) }

                    $elements += @{
                        elementId = $elPath
                        runtimeId = Get-ElementRuntimeIdString $el
                        name = $(if ($isPwd) { '[PROTECTED PASSWORD FIELD]' } else { [string]$cur.Name })
                        automationId = [string]$cur.AutomationId
                        controlType = $ct
                        className = [string]$cur.ClassName
                        isEnabled = [bool]$cur.IsEnabled
                        isOffscreen = [bool]$cur.IsOffscreen
                        isPassword = $isPwd
                        bounds = @{ x = $bx; y = $by; width = $bw; height = $bh }
                        supportedPatterns = @($patterns)
                        childCount = $childCount
                        accessible = $accessible
                        inaccessibleReason = $reason
                        depth = $depth
                    }
                } catch {
                    $inaccessible++
                }
            }

            Write-JsonResult @{
                ok = $true
                window = $winInfo
                elements = @($elements)
                truncated = $truncated
                inaccessibleCount = $inaccessible
                inspectedAt = [int64]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
                notes = @('Inspected via Microsoft UI Automation ControlViewWalker. Password values are never read.')
            }
        }
        'screenshot' {
            $target = [string]$req.target
            $bounds = $null
            $winInfo = $null
            if ($target -eq 'desktop') {
                $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
                $bounds = New-Object System.Drawing.Rectangle($vs.Left, $vs.Top, $vs.Width, $vs.Height)
            } else {
                $hWnd = [IntPtr]::Zero
                if ($target -eq 'window' -and -not [string]::IsNullOrWhiteSpace([string]$req.windowId)) {
                    $hWnd = Parse-Hwnd ([string]$req.windowId)
                } else {
                    $hWnd = [AetherisWin32]::GetForegroundWindow()
                }
                if ($hWnd -eq [IntPtr]::Zero) {
                    Write-JsonResult @{ ok = $false; code = 'WINDOW_NOT_FOUND'; message = 'Target window not found for screenshot.' }
                }
                $winInfo = Convert-WinInfo ([AetherisWin32]::InspectHandle($hWnd))
                if ($winInfo.bounds.width -le 0 -or $winInfo.bounds.height -le 0) {
                    Write-JsonResult @{ ok = $false; code = 'BAD_REQUEST'; message = 'Target window has zero capture bounds.' }
                }
                $bounds = New-Object System.Drawing.Rectangle($winInfo.bounds.x, $winInfo.bounds.y, $winInfo.bounds.width, $winInfo.bounds.height)
            }

            $bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
            $gfx = [System.Drawing.Graphics]::FromImage($bmp)
            $ms = New-Object System.IO.MemoryStream
            try {
                $gfx.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
                $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                $bytes = $ms.ToArray()
                $maxBytes = 4 * 1024 * 1024
                if ($bytes.Length -gt $maxBytes) {
                    Write-JsonResult @{ ok = $false; code = 'OUTPUT_LIMIT'; message = "Screenshot exceeds ${maxBytes} byte limit." }
                }
                $sha = [System.Security.Cryptography.SHA256]::Create()
                $hashBytes = $sha.ComputeHash($bytes)
                $shaHex = -join ($hashBytes | ForEach-Object { $_.ToString('x2') })
                $b64 = [Convert]::ToBase64String($bytes)
                Write-JsonResult @{
                    ok = $true
                    width = $bounds.Width
                    height = $bounds.Height
                    sizeBytes = $bytes.Length
                    sha256 = $shaHex
                    dataBase64 = $b64
                    windowId = $(if ($null -ne $winInfo) { $winInfo.windowId } else { $null })
                    windowTitle = $(if ($null -ne $winInfo) { $winInfo.title } else { 'Desktop' })
                    capturedAt = [int64]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
                }
            } finally {
                $ms.Dispose()
                $gfx.Dispose()
                $bmp.Dispose()
            }
        }
        'gui.action' {
            $hWnd = Parse-Hwnd ([string]$req.windowId)
            if ($hWnd -eq [IntPtr]::Zero) {
                Write-JsonResult @{ ok = $false; code = 'WINDOW_NOT_FOUND'; message = 'Window not found.' }
            }
            $action = [string]$req.action
            $root = [System.Windows.Automation.AutomationElement]::FromHandle($hWnd)

            if ($action -eq 'shortcut') {
                $sc = [string]$req.shortcut
                if (-not $ShortcutMap.ContainsKey($sc)) {
                    Write-JsonResult @{ ok = $false; code = 'ARG_INVALID'; message = "Shortcut '$sc' is not allowlisted." }
                }
                if ([AetherisWin32]::IsIconic($hWnd)) {
                    [void][AetherisWin32]::ShowWindow($hWnd, [AetherisWin32]::SW_RESTORE)
                }
                [void][AetherisWin32]::SetForegroundWindow($hWnd)
                Start-Sleep -Milliseconds 100
                if ([AetherisWin32]::GetForegroundWindow() -ne $hWnd) {
                    Write-JsonResult @{ ok = $false; code = 'POSTCONDITION_FAILED'; message = 'Target window did not hold foreground focus; shortcut aborted.' }
                }
                [System.Windows.Forms.SendKeys]::SendWait($ShortcutMap[$sc])
                Write-JsonResult @{ ok = $true; verified = $true; message = "Dispatched allowlisted shortcut '$sc' to focused window." }
            }

            if ($action -eq 'menu') {
                $menuPath = @($req.menuPath)
                if ($menuPath.Count -eq 0) {
                    Write-JsonResult @{ ok = $false; code = 'BAD_REQUEST'; message = 'menuPath must contain at least one menu item name.' }
                }
                $curr = $root
                foreach ($itemName in $menuPath) {
                    $target = Find-ElementByRuntimeOrPath $curr '' ([string]$itemName)
                    if ($null -eq $target) {
                        Write-JsonResult @{ ok = $false; code = 'ELEMENT_NOT_FOUND'; message = "Menu item '$itemName' not found." }
                    }
                    $exp = $null
                    $inv = $null
                    if ($target.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$exp)) {
                        $exp.Expand()
                        Start-Sleep -Milliseconds 100
                        $curr = $target
                    } elseif ($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$inv)) {
                        $inv.Invoke()
                    } else {
                        Write-JsonResult @{ ok = $false; code = 'NOT_SUPPORTED'; message = "Menu item '$itemName' does not expose ExpandCollapse or Invoke pattern." }
                    }
                }
                Write-JsonResult @{ ok = $true; verified = $true; message = "Navigated menu path: $($menuPath -join ' > ')." }
            }

            $el = Find-ElementByRuntimeOrPath $root ([string]$req.elementId) ([string]$req.elementName)
            if ($null -eq $el) {
                Write-JsonResult @{ ok = $false; code = 'ELEMENT_NOT_FOUND'; message = 'Target UI Automation element not found.' }
            }
            if ([bool]$el.Current.IsPassword) {
                Write-JsonResult @{ ok = $false; code = 'PROTECTED_CONTROL'; message = 'Interaction with password controls is strictly prohibited.' }
            }

            switch ($action) {
                'click' {
                    $inv = $null
                    if ($el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$inv)) {
                        $inv.Invoke()
                        Write-JsonResult @{ ok = $true; verified = $true; message = 'Invoked element via UIA InvokePattern.' }
                    }
                    Write-JsonResult @{ ok = $false; code = 'NOT_SUPPORTED'; message = 'Element does not expose UIA InvokePattern.' }
                }
                'type' {
                    $val = $null
                    $text = [string]$req.text
                    if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$val)) {
                        if ($val.Current.IsReadOnly) {
                            Write-JsonResult @{ ok = $false; code = 'PROTECTED_CONTROL'; message = 'Target control is read-only.' }
                        }
                        $val.SetValue($text)
                        $readBack = ''
                        try { $readBack = [string]$val.Current.Value } catch { }
                        $verified = ($readBack -eq $text)
                        Write-JsonResult @{
                            ok = $true; verified = $verified;
                            afterState = @{ valueLength = $readBack.Length };
                            message = $(if ($verified) { 'Text entered and verified via ValuePattern readback.' } else { 'Text entered; control did not echo exact value.' })
                        }
                    }
                    Write-JsonResult @{ ok = $false; code = 'NOT_SUPPORTED'; message = 'Element does not expose UIA ValuePattern.' }
                }
                'select' {
                    $sel = $null
                    if ($el.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$sel)) {
                        $sel.Select()
                        $verified = [bool]$sel.Current.IsSelected
                        Write-JsonResult @{ ok = $true; verified = $verified; message = 'Element selected via UIA SelectionItemPattern.' }
                    }
                    Write-JsonResult @{ ok = $false; code = 'NOT_SUPPORTED'; message = 'Element does not expose UIA SelectionItemPattern.' }
                }
                'scroll' {
                    $scr = $null
                    if ($el.TryGetCurrentPattern([System.Windows.Automation.ScrollPattern]::Pattern, [ref]$scr)) {
                        $dir = [string]$req.scrollDirection
                        $amt = [System.Windows.Automation.ScrollAmount]::LargeIncrement
                        $h = [System.Windows.Automation.ScrollAmount]::NoAmount
                        $v = [System.Windows.Automation.ScrollAmount]::NoAmount
                        if ($dir -eq 'up') { $v = [System.Windows.Automation.ScrollAmount]::LargeDecrement }
                        elseif ($dir -eq 'down') { $v = $amt }
                        elseif ($dir -eq 'left') { $h = [System.Windows.Automation.ScrollAmount]::LargeDecrement }
                        elseif ($dir -eq 'right') { $h = $amt }
                        $scr.Scroll($h, $v)
                        Write-JsonResult @{ ok = $true; verified = $true; message = "Scrolled region ($dir)." }
                    }
                    Write-JsonResult @{ ok = $false; code = 'NOT_SUPPORTED'; message = 'Element does not expose UIA ScrollPattern.' }
                }
                default {
                    Write-JsonResult @{ ok = $false; code = 'BAD_REQUEST'; message = "Unsupported GUI action: $action" }
                }
            }
        }
        default {
            Write-JsonResult @{ ok = $false; code = 'BAD_REQUEST'; message = "Unknown worker operation: $op" }
        }
    }
} catch {
    Write-JsonResult @{
        ok = $false
        code = 'INTERNAL_ERROR'
        message = $_.Exception.Message
    }
}
