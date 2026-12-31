import type {
  ApplicationControlProfile,
  DesktopCapability,
  DesktopWindowInfo,
} from './desktopProtocol';

/**
 * Explicit application-specific control profiles for Phase 25.
 * Never claims universal compatibility — every profile declares its exact
 * supported operations, required capabilities, accessible control types,
 * known limitations, and verification rules.
 */
export const APPLICATION_CONTROL_PROFILES: ApplicationControlProfile[] = [
  {
    id: 'notepad',
    displayName: 'Windows Notepad',
    processNames: ['notepad', 'notepad.exe'],
    category: 'editor',
    description: 'Safe plain-text editor profile for window control, UIA inspection, and text interaction.',
    supportedOps: [
      'window.list',
      'window.read',
      'window.focus',
      'window.minimize',
      'window.restore',
      'window.maximize',
      'window.close',
      'gui.inspect',
      'gui.click',
      'gui.type',
      'gui.select',
      'gui.scroll',
      'gui.menu',
      'gui.shortcut',
      'screenshot.active',
    ],
    requiredCapabilities: ['window.list', 'window.read'],
    allowedControlTypes: [
      'Document',
      'Edit',
      'Button',
      'MenuItem',
      'MenuBar',
      'TabItem',
      'Text',
      'ScrollBar',
    ],
    closeRequiresApproval: true,
    inputRequiresApproval: true,
    knownLimitations: [
      'Windows 11 tabbed Notepad uses RichEdit/XAML hybrid controls; some nested menu items require ExpandCollapse first.',
      'Unsaved document prompts block automatic close until the user resolves the dialog.',
    ],
    verificationRules: [
      'window.focus verifies GetForegroundWindow matches target HWND.',
      'window.minimize/maximize/restore verify IsIconic/IsZoomed state flags.',
      'window.close verifies window handle no longer exists or flags pending confirmation dialog.',
      'gui.type verifies ValuePattern text matches expected input when supported.',
    ],
  },
  {
    id: 'calculator',
    displayName: 'Windows Calculator',
    processNames: ['calculatorapp', 'calculatorapp.exe', 'calc', 'calc.exe'],
    category: 'utility',
    description: 'Safe UWP utility profile for testing UI Automation button invocation and result readout.',
    supportedOps: [
      'window.list',
      'window.read',
      'window.focus',
      'window.minimize',
      'window.restore',
      'window.maximize',
      'window.close',
      'gui.inspect',
      'gui.click',
      'gui.shortcut',
      'screenshot.active',
    ],
    requiredCapabilities: ['window.list', 'window.read'],
    allowedControlTypes: ['Button', 'Text', 'Group', 'MenuItem', 'ListItem'],
    closeRequiresApproval: false,
    inputRequiresApproval: true,
    knownLimitations: [
      'UWP ApplicationFrameHost wraps the inner CalculatorApp UIA tree; display text is exposed as Text with AutomationId CalculatorResults.',
    ],
    verificationRules: [
      'gui.click verifies InvokePattern completed without error.',
      'window state operations verify Win32 flags post-transition.',
    ],
  },
  {
    id: 'vscode',
    displayName: 'Visual Studio Code',
    processNames: ['code', 'code.exe'],
    category: 'dev',
    description: 'Developer IDE profile with read/inspect/focus/screenshot and controlled UIA interactions.',
    supportedOps: [
      'window.list',
      'window.read',
      'window.focus',
      'window.minimize',
      'window.restore',
      'window.maximize',
      'window.close',
      'gui.inspect',
      'gui.click',
      'gui.scroll',
      'gui.shortcut',
      'screenshot.active',
    ],
    requiredCapabilities: ['window.list', 'window.read'],
    allowedControlTypes: [
      'Button',
      'MenuItem',
      'TabItem',
      'TreeItem',
      'ListItem',
      'Text',
      'Document',
      'Edit',
      'ToolBar',
    ],
    closeRequiresApproval: true,
    inputRequiresApproval: true,
    knownLimitations: [
      'Electron/Chromium canvas editor exposes limited per-line UIA nodes unless screen-reader mode is enabled.',
      'Arbitrary text typing into integrated terminal is intentionally excluded from this profile.',
    ],
    verificationRules: [
      'window.focus verifies VS Code window becomes foreground.',
      'gui.shortcut verifies allowlisted shortcut was dispatched only while target window is foreground.',
    ],
  },
  {
    id: 'explorer',
    displayName: 'Windows File Explorer',
    processNames: ['explorer', 'explorer.exe'],
    category: 'system',
    description: 'Read/inspect/focus/window-management profile for File Explorer.',
    supportedOps: [
      'window.list',
      'window.read',
      'window.focus',
      'window.minimize',
      'window.restore',
      'window.maximize',
      'gui.inspect',
      'gui.select',
      'gui.scroll',
      'screenshot.active',
    ],
    requiredCapabilities: ['window.list', 'window.read'],
    allowedControlTypes: ['ListItem', 'TreeItem', 'Button', 'TabItem', 'Text', 'ToolBar', 'HeaderItem'],
    closeRequiresApproval: true,
    inputRequiresApproval: true,
    knownLimitations: [
      'Closing Explorer shell windows is excluded from automated profile operations to protect desktop stability.',
      'System taskbar and Start Menu controls are outside approved user-window inspection.',
    ],
    verificationRules: [
      'window.focus verifies foreground window handle matches target Explorer window.',
      'gui.select verifies SelectionItemPattern.IsSelected state after invocation.',
    ],
  },
  {
    id: 'paint',
    displayName: 'Windows Paint',
    processNames: ['mspaint', 'mspaint.exe'],
    category: 'media',
    description: 'Safe utility image editor profile for window control, inspection, and screenshots.',
    supportedOps: [
      'window.list',
      'window.read',
      'window.focus',
      'window.minimize',
      'window.restore',
      'window.maximize',
      'window.close',
      'gui.inspect',
      'gui.click',
      'gui.menu',
      'screenshot.active',
    ],
    requiredCapabilities: ['window.list', 'window.read'],
    allowedControlTypes: ['Button', 'MenuItem', 'RadioButton', 'TabItem', 'Text', 'ToolBar'],
    closeRequiresApproval: true,
    inputRequiresApproval: true,
    knownLimitations: [
      'Freehand canvas drawing via raw coordinates is intentionally unsupported; only accessible toolbar/menu controls are targeted.',
    ],
    verificationRules: [
      'window.close requires user approval because canvas changes may be unsaved.',
    ],
  },
  {
    id: 'edge',
    displayName: 'Microsoft Edge',
    processNames: ['msedge', 'msedge.exe'],
    category: 'browser',
    description: 'Read-only browser inspection profile (window management, UIA read, and active-window screenshot).',
    supportedOps: [
      'window.list',
      'window.read',
      'window.focus',
      'window.minimize',
      'window.restore',
      'window.maximize',
      'gui.inspect',
      'gui.scroll',
      'screenshot.active',
    ],
    requiredCapabilities: ['window.list', 'window.read'],
    allowedControlTypes: ['TabItem', 'Button', 'Text', 'Hyperlink', 'Document', 'Heading'],
    closeRequiresApproval: true,
    inputRequiresApproval: true,
    knownLimitations: [
      'Text typing, clicking, and shortcuts inside browsers are intentionally disabled in this profile to prevent credential or session interaction.',
      'Password fields and protected banking/DRM surfaces are strictly blocked.',
    ],
    verificationRules: [
      'Inspection skips all IsPassword controls and never exposes credential values.',
    ],
  },
  {
    id: 'chrome',
    displayName: 'Google Chrome',
    processNames: ['chrome', 'chrome.exe'],
    category: 'browser',
    description: 'Read-only browser inspection profile (window management, UIA read, and active-window screenshot).',
    supportedOps: [
      'window.list',
      'window.read',
      'window.focus',
      'window.minimize',
      'window.restore',
      'window.maximize',
      'gui.inspect',
      'gui.scroll',
      'screenshot.active',
    ],
    requiredCapabilities: ['window.list', 'window.read'],
    allowedControlTypes: ['TabItem', 'Button', 'Text', 'Hyperlink', 'Document', 'Heading'],
    closeRequiresApproval: true,
    inputRequiresApproval: true,
    knownLimitations: [
      'Text typing, clicking, and shortcuts inside browsers are intentionally disabled in this profile to prevent credential or session interaction.',
      'Password fields and DRM-protected windows may appear blank or inaccessible.',
    ],
    verificationRules: [
      'Inspection skips all IsPassword controls and never exposes credential values.',
    ],
  },
];

export function getApplicationProfileById(id: string | null | undefined): ApplicationControlProfile | null {
  if (!id) return null;
  return APPLICATION_CONTROL_PROFILES.find((p) => p.id === id) ?? null;
}

export function matchWindowToProfile(
  win: Pick<DesktopWindowInfo, 'processName' | 'title' | 'className'>
): ApplicationControlProfile | null {
  const proc = (win.processName || '').trim().toLowerCase();
  for (const profile of APPLICATION_CONTROL_PROFILES) {
    if (profile.processNames.some((n) => proc === n.toLowerCase())) {
      return profile;
    }
  }
  // Handle UWP ApplicationFrameHost wrapper for Windows Calculator
  if (proc === 'applicationframehost' || proc === 'applicationframehost.exe') {
    if ((win.title || '').toLowerCase().includes('calculator')) {
      return getApplicationProfileById('calculator');
    }
  }
  return null;
}

export function isCapabilityAllowedByProfile(
  profile: ApplicationControlProfile | null,
  capability: DesktopCapability
): boolean {
  if (!profile) return false;
  return profile.supportedOps.includes(capability);
}
