import type { DesktopCapability } from './desktopProtocol';

export type GuiSideEffectClass =
  | 'none'
  | 'read_only_capture'
  | 'window_state'
  | 'ui_interaction'
  | 'destructive_window';

export interface DesktopGuiCapabilitySpec {
  id: DesktopCapability;
  ownerAgentId: string;
  label: string;
  description: string;
  requiredPermissions: DesktopCapability[];
  inputSchema: Array<{ name: string; type: string; required: boolean; description: string }>;
  sideEffect: GuiSideEffectClass;
  defaultDryRun: boolean;
  requiresApproval: boolean;
  timeoutMs: number;
  postcondition: string;
  cancellable: boolean;
}

/**
 * Phase 25 Mission Engine specifications for native Windows GUI capabilities.
 * All consequential actions default to dry-run, require explicit approval,
 * declare postconditions, timeouts, and cancellation support.
 */
export const DESKTOP_GUI_CAPABILITY_SPECS: DesktopGuiCapabilitySpec[] = [
  {
    id: 'window.list',
    ownerAgentId: 'gecko',
    label: 'List Top-Level Windows',
    description: 'Enumerate visible top-level windows with process metadata and profile matches.',
    requiredPermissions: ['window.list'],
    inputSchema: [],
    sideEffect: 'none',
    defaultDryRun: false,
    requiresApproval: false,
    timeoutMs: 8_000,
    postcondition: 'Returns array of DesktopWindowInfo entries.',
    cancellable: true,
  },
  {
    id: 'window.read',
    ownerAgentId: 'oracle',
    label: 'Read Window Metadata',
    description: 'Retrieve title, bounds, process, responsiveness, and profile details for a window.',
    requiredPermissions: ['window.read'],
    inputSchema: [{ name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' }],
    sideEffect: 'none',
    defaultDryRun: false,
    requiresApproval: false,
    timeoutMs: 6_000,
    postcondition: 'Returns validated window metadata or WINDOW_NOT_FOUND.',
    cancellable: true,
  },
  {
    id: 'window.focus',
    ownerAgentId: 'steve',
    label: 'Focus Window',
    description: 'Bring an approved application window to the foreground.',
    requiredPermissions: ['window.focus'],
    inputSchema: [{ name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' }],
    sideEffect: 'window_state',
    defaultDryRun: true,
    requiresApproval: false,
    timeoutMs: 8_000,
    postcondition: 'Foreground window handle matches target windowId.',
    cancellable: true,
  },
  {
    id: 'window.minimize',
    ownerAgentId: 'steve',
    label: 'Minimize Window',
    description: 'Minimize an approved application window.',
    requiredPermissions: ['window.minimize'],
    inputSchema: [{ name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' }],
    sideEffect: 'window_state',
    defaultDryRun: true,
    requiresApproval: false,
    timeoutMs: 8_000,
    postcondition: 'Window reports minimized=true.',
    cancellable: true,
  },
  {
    id: 'window.restore',
    ownerAgentId: 'steve',
    label: 'Restore Window',
    description: 'Restore a minimized or maximized approved application window.',
    requiredPermissions: ['window.restore'],
    inputSchema: [{ name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' }],
    sideEffect: 'window_state',
    defaultDryRun: true,
    requiresApproval: false,
    timeoutMs: 8_000,
    postcondition: 'Window reports minimized=false and maximized=false.',
    cancellable: true,
  },
  {
    id: 'window.maximize',
    ownerAgentId: 'steve',
    label: 'Maximize Window',
    description: 'Maximize an approved application window.',
    requiredPermissions: ['window.maximize'],
    inputSchema: [{ name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' }],
    sideEffect: 'window_state',
    defaultDryRun: true,
    requiresApproval: false,
    timeoutMs: 8_000,
    postcondition: 'Window reports maximized=true.',
    cancellable: true,
  },
  {
    id: 'window.close',
    ownerAgentId: 'steve',
    label: 'Close Window',
    description: 'Request graceful close (WM_CLOSE) on an approved window with explicit user approval.',
    requiredPermissions: ['window.close'],
    inputSchema: [
      { name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' },
      { name: 'approvalId', type: 'string', required: false, description: 'One-time approval ID.' },
    ],
    sideEffect: 'destructive_window',
    defaultDryRun: true,
    requiresApproval: true,
    timeoutMs: 10_000,
    postcondition: 'Window handle closed or pending unsaved-work dialog disclosed.',
    cancellable: true,
  },
  {
    id: 'gui.inspect',
    ownerAgentId: 'veronica',
    label: 'Inspect Accessibility Tree',
    description: 'Read supported UI Automation elements inside an approved window (skips password values).',
    requiredPermissions: ['gui.inspect'],
    inputSchema: [{ name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' }],
    sideEffect: 'none',
    defaultDryRun: false,
    requiresApproval: false,
    timeoutMs: 12_000,
    postcondition: 'Returns bounded list of UiElementInfo nodes and inaccessible count.',
    cancellable: true,
  },
  {
    id: 'gui.click',
    ownerAgentId: 'steve',
    label: 'Click UI Element',
    description: 'Invoke an approved accessible UI element via UIA InvokePattern.',
    requiredPermissions: ['gui.click'],
    inputSchema: [
      { name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' },
      { name: 'elementId', type: 'string', required: true, description: 'Target UIA elementId.' },
    ],
    sideEffect: 'ui_interaction',
    defaultDryRun: true,
    requiresApproval: true,
    timeoutMs: 10_000,
    postcondition: 'UIA InvokePattern succeeds without error.',
    cancellable: true,
  },
  {
    id: 'gui.type',
    ownerAgentId: 'steve',
    label: 'Enter Text Into Control',
    description: 'Enter validated text into an approved non-password UIA input control.',
    requiredPermissions: ['gui.type'],
    inputSchema: [
      { name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' },
      { name: 'elementId', type: 'string', required: true, description: 'Target UIA input elementId.' },
      { name: 'text', type: 'string', required: true, description: 'Plain text (max 2000 chars).' },
    ],
    sideEffect: 'ui_interaction',
    defaultDryRun: true,
    requiresApproval: true,
    timeoutMs: 10_000,
    postcondition: 'Target control value matches entered text when ValuePattern supports readout.',
    cancellable: true,
  },
  {
    id: 'gui.select',
    ownerAgentId: 'steve',
    label: 'Select UI Control',
    description: 'Select an accessible item via UIA SelectionItemPattern.',
    requiredPermissions: ['gui.select'],
    inputSchema: [
      { name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' },
      { name: 'elementId', type: 'string', required: true, description: 'Target UIA elementId.' },
    ],
    sideEffect: 'ui_interaction',
    defaultDryRun: true,
    requiresApproval: true,
    timeoutMs: 10_000,
    postcondition: 'Element reports selected state when readable.',
    cancellable: true,
  },
  {
    id: 'gui.scroll',
    ownerAgentId: 'steve',
    label: 'Scroll UI Region',
    description: 'Scroll an approved accessible region via UIA ScrollPattern.',
    requiredPermissions: ['gui.scroll'],
    inputSchema: [
      { name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' },
      { name: 'elementId', type: 'string', required: false, description: 'Target scrollable elementId.' },
      { name: 'scrollDirection', type: 'string', required: true, description: 'up | down | left | right' },
    ],
    sideEffect: 'ui_interaction',
    defaultDryRun: true,
    requiresApproval: false,
    timeoutMs: 8_000,
    postcondition: 'ScrollPattern completes or reports non-scrollable region.',
    cancellable: true,
  },
  {
    id: 'gui.menu',
    ownerAgentId: 'steve',
    label: 'Navigate Accessible Menu',
    description: 'Expand and invoke an approved accessible menu path.',
    requiredPermissions: ['gui.menu'],
    inputSchema: [
      { name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' },
      { name: 'menuPath', type: 'array', required: true, description: 'Ordered menu item names.' },
    ],
    sideEffect: 'ui_interaction',
    defaultDryRun: true,
    requiresApproval: true,
    timeoutMs: 10_000,
    postcondition: 'Target menu item invoked cleanly.',
    cancellable: true,
  },
  {
    id: 'gui.shortcut',
    ownerAgentId: 'steve',
    label: 'Send Allowlisted Shortcut',
    description: 'Dispatch an explicitly allowlisted non-destructive shortcut to a focused approved window.',
    requiredPermissions: ['gui.shortcut'],
    inputSchema: [
      { name: 'windowId', type: 'string', required: true, description: 'Target window handle ID.' },
      { name: 'shortcut', type: 'string', required: true, description: 'Allowlisted shortcut string.' },
    ],
    sideEffect: 'ui_interaction',
    defaultDryRun: true,
    requiresApproval: true,
    timeoutMs: 8_000,
    postcondition: 'Shortcut sent only while target window held foreground focus.',
    cancellable: true,
  },
  {
    id: 'screenshot.active',
    ownerAgentId: 'spectre',
    label: 'Capture Active Window Screenshot',
    description: 'Capture PNG screenshot of the active approved window (retained in memory only).',
    requiredPermissions: ['screenshot.active'],
    inputSchema: [{ name: 'windowId', type: 'string', required: false, description: 'Optional specific window ID.' }],
    sideEffect: 'read_only_capture',
    defaultDryRun: false,
    requiresApproval: false,
    timeoutMs: 10_000,
    postcondition: 'Returns PNG metadata, dimensions, SHA-256 checksum, and base64 preview.',
    cancellable: true,
  },
  {
    id: 'screenshot.desktop',
    ownerAgentId: 'spectre',
    label: 'Capture Desktop Screenshot',
    description: 'Capture full desktop PNG screenshot with explicit user authorization.',
    requiredPermissions: ['screenshot.desktop'],
    inputSchema: [],
    sideEffect: 'read_only_capture',
    defaultDryRun: false,
    requiresApproval: true,
    timeoutMs: 10_000,
    postcondition: 'Returns PNG metadata, dimensions, SHA-256 checksum, and base64 preview.',
    cancellable: true,
  },
];

export function getGuiCapabilitySpec(id: DesktopCapability): DesktopGuiCapabilitySpec | undefined {
  return DESKTOP_GUI_CAPABILITY_SPECS.find((s) => s.id === id);
}
