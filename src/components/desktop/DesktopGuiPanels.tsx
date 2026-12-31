import { useState } from 'react';
import {
  Camera,
  Eye,
  History,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointerClick,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALLOWED_GUI_SHORTCUTS,
  PHASE25_INTERACTION_CAPABILITIES,
  type DesktopCapability,
  type DesktopWindowInfo,
  type GuiActionPreview,
  type GuiActionType,
  type ScrollDirection,
  type UiElementInfo,
  type WindowStateOperation,
} from '../../core/desktop/desktopProtocol';
import {
  desktopBridgeClient,
  type DesktopBridgeClientState,
} from '../../core/desktop/desktopBridgeClient';

export type Phase25PanelTab =
  | 'windows'
  | 'profiles'
  | 'inspector'
  | 'screenshots'
  | 'console'
  | 'gui_permissions'
  | 'gui_history';

interface Props {
  activeTab: Phase25PanelTab;
  state: DesktopBridgeClientState;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onClearFeedback: () => void;
  onSwitchTab: (tab: Phase25PanelTab) => void;
}

export function DesktopGuiPanels({
  activeTab,
  state,
  onNotice,
  onError,
  onClearFeedback,
  onSwitchTab,
}: Props) {
  const [selectedWindow, setSelectedWindow] = useState<DesktopWindowInfo | null>(null);
  const [elements, setElements] = useState<UiElementInfo[]>([]);
  const [inspectNotes, setInspectNotes] = useState<string[]>([]);
  const [inaccessibleCount, setInaccessibleCount] = useState(0);
  const [selectedElement, setSelectedElement] = useState<UiElementInfo | null>(null);
  const [busy, setBusy] = useState(false);

  // GUI Action Console state (defaults safely to dry-run!)
  const [actionType, setActionType] = useState<GuiActionType>('click');
  const [actionWindowId, setActionWindowId] = useState('');
  const [actionElementId, setActionElementId] = useState('');
  const [actionText, setActionText] = useState('');
  const [actionShortcut, setActionShortcut] = useState(ALLOWED_GUI_SHORTCUTS[0]);
  const [scrollDir, setScrollDir] = useState<ScrollDirection>('down');
  const [menuPathText, setMenuPathText] = useState('');
  const [dryRun, setDryRun] = useState(true);
  const [lastPreview, setLastPreview] = useState<GuiActionPreview | null>(null);
  const [lastResult, setLastResult] = useState<string | null>(null);

  // Screenshot retention option
  const [retainShots, setRetainShots] = useState(true);

  const handleListWindows = async () => {
    onClearFeedback();
    setBusy(true);
    try {
      const res = await desktopBridgeClient.listWindows();
      if (!res.ok) {
        onError(`${res.error?.code ?? 'ERROR'}: ${res.error?.message ?? 'Window enumeration failed.'}`);
        return;
      }
      onNotice(`Discovered ${res.data?.windows.length ?? 0} visible top-level window(s).`);
    } finally {
      setBusy(false);
    }
  };

  const handleWindowOp = async (win: DesktopWindowInfo, op: WindowStateOperation) => {
    onClearFeedback();
    setBusy(true);
    try {
      const res = await desktopBridgeClient.setWindowState(win.windowId, op, { dryRun: false });
      if (!res.ok) {
        onError(`${res.error?.code ?? 'ERROR'}: ${res.error?.message ?? `${op} failed.`}`);
        return;
      }
      if (res.data?.approvalRequired) {
        onNotice(`Approval required (${res.data.approval?.id}) to ${op} "${win.title}". Approve in Interaction Permissions.`);
        return;
      }
      onNotice(res.data?.message ?? `Executed window.${op}.`);
      await handleListWindows();
    } finally {
      setBusy(false);
    }
  };

  const handleInspect = async (win: DesktopWindowInfo) => {
    onClearFeedback();
    setSelectedWindow(win);
    setActionWindowId(win.windowId);
    setBusy(true);
    try {
      const res = await desktopBridgeClient.inspectWindow(win.windowId);
      if (!res.ok || !res.data) {
        setElements([]);
        onError(`${res.error?.code ?? 'ERROR'}: ${res.error?.message ?? 'Accessibility inspection failed.'}`);
        return;
      }
      setElements(res.data.elements);
      setInspectNotes(res.data.notes);
      setInaccessibleCount(res.data.inaccessibleCount);
      onSwitchTab('inspector');
      onNotice(`Inspected ${res.data.elements.length} UI Automation node(s) in "${win.title}".`);
    } finally {
      setBusy(false);
    }
  };

  const handleCaptureScreenshot = async (target: 'active_window' | 'desktop' | 'window', windowId?: string) => {
    onClearFeedback();
    setBusy(true);
    try {
      const res = await desktopBridgeClient.captureScreenshot(target, { windowId, retain: retainShots });
      if (!res.ok) {
        onError(`${res.error?.code ?? 'ERROR'}: ${res.error?.message ?? 'Screenshot failed.'}`);
        return;
      }
      if (res.data?.approvalRequired) {
        onNotice(`Approval required (${res.data.approval?.id}) for full desktop screenshot. Approve in Interaction Permissions.`);
        return;
      }
      const s = res.data?.screenshot;
      if (s) {
        onNotice(`Captured ${s.width}x${s.height} PNG (${Math.round(s.sizeBytes / 1024)} KB, sha256=${s.sha256.slice(0, 12)}...).`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteAction = async () => {
    onClearFeedback();
    if (!actionWindowId.trim()) {
      onError('Select or enter a target windowId first.');
      return;
    }
    setBusy(true);
    setLastResult(null);
    try {
      const menuPath = menuPathText
        .split('>')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await desktopBridgeClient.executeGuiAction({
        action: actionType,
        windowId: actionWindowId.trim(),
        elementId: actionElementId.trim() || undefined,
        text: actionType === 'type' ? actionText : undefined,
        shortcut: actionType === 'shortcut' ? actionShortcut : undefined,
        scrollDirection: actionType === 'scroll' ? scrollDir : undefined,
        menuPath: actionType === 'menu' ? menuPath : undefined,
        dryRun,
      });
      if (!res.ok) {
        onError(`${res.error?.code ?? 'ERROR'}: ${res.error?.message ?? 'GUI action rejected.'}`);
        return;
      }
      if (res.data?.preview) setLastPreview(res.data.preview);
      if (res.data?.approvalRequired) {
        onNotice(`Approval requested (${res.data.approval?.id}). Approve in Interaction Permissions before running.`);
        return;
      }
      setLastResult(
        `[dryRun=${res.data?.dryRun} · verified=${res.data?.verified} · ${res.data?.durationMs ?? 0}ms] ${res.data?.message ?? ''}`
      );
      if (res.data?.dryRun) {
        onNotice('Dry-run preview generated. Uncheck DRY-RUN only when ready to request execution.');
      } else {
        onNotice(res.data?.message ?? 'GUI action finished.');
      }
    } finally {
      setBusy(false);
    }
  };

  const enabledCaps = new Set(state.permissions?.enabledCapabilities ?? []);

  return (
    <div className="space-y-4">
      {/* 1. LIVE WINDOW MONITOR */}
      {activeTab === 'windows' && (
        <div className="border border-white/8 bg-[#080a0f] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                <Monitor className="h-3.5 w-3.5 text-cyan-400" />
                LIVE WINDOW MONITOR
              </h2>
              <p className="mt-0.5 font-mono-tabular text-[10px] text-slate-500">
                Backend: {state.guiBackend ?? 'Not connected'} · Only approved profiles permit control
              </p>
            </div>
            <button
              type="button"
              disabled={busy || !state.paired}
              onClick={() => void handleListWindows()}
              className="inline-flex items-center gap-1 border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40"
            >
              <RefreshCw className="h-3 w-3" />
              ENUMERATE WINDOWS
            </button>
          </div>

          {state.windows.length === 0 ? (
            <p className="mt-3 text-[11px] text-slate-500">
              No windows listed yet. Pair with the Windows Desktop Bridge, grant <code>window.list</code>, and click ENUMERATE WINDOWS.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {state.windows.map((w) => (
                <div key={w.windowId} className="border border-white/8 bg-[#05070b] p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-mono-tabular text-xs font-semibold text-slate-100">
                          {w.title || '(Untitled)'}
                        </span>
                        <span className={`border px-1.5 py-0.5 font-mono-tabular text-[9px] ${w.appProfileId ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/40 bg-amber-500/10 text-amber-300'}`}>
                          {w.appProfileId ? `PROFILE: ${w.appProfileId.toUpperCase()}` : 'NO PROFILE'}
                        </span>
                        {w.active && <span className="border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono-tabular text-[9px] text-cyan-300">ACTIVE</span>}
                        {!w.responsive && <span className="border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 font-mono-tabular text-[9px] text-rose-300">UNRESPONSIVE</span>}
                      </div>
                      <div className="mt-1 font-mono-tabular text-[10px] text-slate-500">
                        HWND {w.windowId} · PID {w.processId} · {w.processName} · {w.bounds.width}×{w.bounds.height}
                        {w.minimized ? ' · MINIMIZED' : w.maximized ? ' · MAXIMIZED' : ''}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={busy} onClick={() => void handleInspect(w)} className="inline-flex items-center gap-1 border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 font-mono-tabular text-[10px] text-cyan-200"><Eye className="h-3 w-3" />INSPECT</button>
                      <button type="button" disabled={busy} onClick={() => void handleWindowOp(w, 'focus')} className="border border-white/15 px-2 py-1 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/[0.06]">FOCUS</button>
                      <button type="button" disabled={busy} onClick={() => void handleWindowOp(w, 'minimize')} className="inline-flex items-center border border-white/15 px-1.5 py-1 text-slate-300 hover:bg-white/[0.06]" title="Minimize"><Minimize2 className="h-3 w-3" /></button>
                      <button type="button" disabled={busy} onClick={() => void handleWindowOp(w, 'restore')} className="inline-flex items-center border border-white/15 px-1.5 py-1 text-slate-300 hover:bg-white/[0.06]" title="Restore"><Square className="h-3 w-3" /></button>
                      <button type="button" disabled={busy} onClick={() => void handleWindowOp(w, 'maximize')} className="inline-flex items-center border border-white/15 px-1.5 py-1 text-slate-300 hover:bg-white/[0.06]" title="Maximize"><Maximize2 className="h-3 w-3" /></button>
                      <button type="button" disabled={busy} onClick={() => void handleCaptureScreenshot('window', w.windowId)} className="inline-flex items-center border border-white/15 px-1.5 py-1 text-slate-300 hover:bg-white/[0.06]" title="Screenshot window"><Camera className="h-3 w-3" /></button>
                      <button type="button" disabled={busy} onClick={() => void handleWindowOp(w, 'close')} className="inline-flex items-center border border-rose-500/40 bg-rose-500/10 px-1.5 py-1 text-rose-200 hover:bg-rose-500/20" title="Close (approval required)"><X className="h-3 w-3" /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. APPLICATION CONTROL PROFILES */}
      {activeTab === 'profiles' && (
        <div className="border border-white/8 bg-[#080a0f] p-4">
          <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
            <Sliders className="h-3.5 w-3.5 text-cyan-400" />
            APPLICATION CONTROL PROFILES
          </h2>
          <p className="mt-1 text-[11px] text-slate-400">
            Aetheris strictly limits GUI control to explicit application profiles. Unsupported applications are blocked with <code>PROFILE_BLOCKED</code>.
          </p>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {state.profiles.map((p) => (
              <div key={p.id} className="border border-white/8 bg-[#05070b] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono-tabular text-xs font-semibold text-slate-100">{p.displayName}</div>
                  <span className="border border-white/15 px-1.5 py-0.5 font-mono-tabular text-[9px] text-slate-300">{p.category.toUpperCase()}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{p.description}</p>
                <div className="mt-2 font-mono-tabular text-[9px] text-cyan-300">
                  OPS: {p.supportedOps.join(', ')}
                </div>
                <div className="mt-1 font-mono-tabular text-[9px] text-slate-500">
                  CONTROLS: {p.allowedControlTypes.join(', ')}
                </div>
                {p.knownLimitations.length > 0 && (
                  <div className="mt-2 border-t border-white/6 pt-1.5 text-[10px] text-amber-300/90">
                    Limits: {p.knownLimitations[0]}
                  </div>
                )}
              </div>
            ))}
          </div>
          {state.profiles.length === 0 && (
            <p className="mt-3 text-[11px] text-slate-500">Pair with the Desktop Bridge to load registered application profiles.</p>
          )}
        </div>
      )}

      {/* 3. ACCESSIBILITY INSPECTOR */}
      {activeTab === 'inspector' && (
        <div className="border border-white/8 bg-[#080a0f] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                <Eye className="h-3.5 w-3.5 text-cyan-400" />
                ACCESSIBILITY INSPECTOR (UIA)
              </h2>
              <p className="mt-0.5 font-mono-tabular text-[10px] text-slate-500">
                {selectedWindow ? `${selectedWindow.title} (HWND ${selectedWindow.windowId}) · ${elements.length} nodes · ${inaccessibleCount} inaccessible` : 'Select a window in Live Window Monitor and click INSPECT'}
              </p>
            </div>
            {selectedWindow && (
              <button type="button" disabled={busy} onClick={() => void handleInspect(selectedWindow)} className="border border-white/15 px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/[0.06]">
                RE-INSPECT
              </button>
            )}
          </div>
          {inspectNotes.length > 0 && (
            <div className="mt-2 border border-white/6 bg-[#05070b] px-2.5 py-1.5 font-mono-tabular text-[10px] text-slate-400">
              {inspectNotes.join(' ')}
            </div>
          )}
          <div className="mt-3 max-h-[24rem] space-y-1 overflow-y-auto">
            {elements.map((el) => (
              <button
                key={el.elementId}
                type="button"
                onClick={() => {
                  setSelectedElement(el);
                  setActionElementId(el.elementId);
                  if (selectedWindow) setActionWindowId(selectedWindow.windowId);
                }}
                className={`flex w-full items-center justify-between gap-2 border px-2.5 py-1.5 text-left font-mono-tabular text-[10px] ${
                  selectedElement?.elementId === el.elementId
                    ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-100'
                    : 'border-white/6 bg-[#05070b] text-slate-300 hover:bg-white/[0.04]'
                }`}
                style={{ paddingLeft: `${10 + el.depth * 14}px` }}
              >
                <div className="min-w-0 truncate">
                  <span className="text-cyan-300">{el.controlType}</span>{' '}
                  <span className="text-slate-100">{el.name || '(unnamed)'}</span>{' '}
                  {el.automationId && <span className="text-slate-500">#{el.automationId}</span>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {el.isPassword && <span className="border border-rose-500/40 bg-rose-500/10 px-1 text-[9px] text-rose-300">PROTECTED</span>}
                  {!el.accessible && !el.isPassword && <span className="border border-amber-500/40 bg-amber-500/10 px-1 text-[9px] text-amber-300">INACCESSIBLE</span>}
                  {el.supportedPatterns.length > 0 && <span className="text-[9px] text-emerald-300">{el.supportedPatterns.join('/')}</span>}
                </div>
              </button>
            ))}
          </div>
          {selectedElement && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-cyan-500/30 bg-cyan-500/10 p-2.5 font-mono-tabular text-[10px]">
              <span className="text-cyan-100">
                Selected: {selectedElement.elementId} ({selectedElement.controlType})
              </span>
              <button
                type="button"
                disabled={selectedElement.isPassword}
                onClick={() => onSwitchTab('console')}
                className="border border-cyan-400/50 bg-cyan-500/20 px-2.5 py-1 text-cyan-100 disabled:opacity-40"
              >
                TARGET IN ACTION CONSOLE
              </button>
            </div>
          )}
        </div>
      )}

      {/* 4. SCREENSHOT VIEWER */}
      {activeTab === 'screenshots' && (
        <div className="border border-white/8 bg-[#080a0f] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                <Camera className="h-3.5 w-3.5 text-cyan-400" />
                SCREENSHOT VIEWER (LOCAL RAM ONLY)
              </h2>
              <p className="mt-0.5 font-mono-tabular text-[10px] text-slate-500">
                Never uploaded externally · Bound to 8 retained captures · Explicit user clear
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 font-mono-tabular text-[10px] text-slate-300">
                <input type="checkbox" checked={retainShots} onChange={(e) => setRetainShots(e.target.checked)} />
                RETAIN IN MEMORY
              </label>
              <button type="button" disabled={busy || !state.paired} onClick={() => void handleCaptureScreenshot('active_window')} className="border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-cyan-200 disabled:opacity-40">
                CAPTURE ACTIVE
              </button>
              <button type="button" disabled={busy || !state.paired} onClick={() => void handleCaptureScreenshot('desktop')} className="border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200 disabled:opacity-40">
                CAPTURE DESKTOP
              </button>
              <button type="button" disabled={state.screenshots.length === 0} onClick={() => void desktopBridgeClient.clearScreenshots()} className="inline-flex items-center gap-1 border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-rose-200 disabled:opacity-40">
                <Trash2 className="h-3 w-3" />
                CLEAR ALL
              </button>
            </div>
          </div>

          {state.screenshots.length === 0 ? (
            <p className="mt-3 text-[11px] text-slate-500">No screenshots retained in memory.</p>
          ) : (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {state.screenshots.map((shot) => (
                <div key={shot.captureId} className="border border-white/8 bg-[#05070b] p-3">
                  <img
                    src={`data:${shot.mimeType};base64,${shot.dataBase64}`}
                    alt={shot.windowTitle ?? shot.target}
                    className="max-h-56 w-full border border-white/8 bg-black object-contain"
                  />
                  <div className="mt-2 flex items-start justify-between gap-2 font-mono-tabular text-[10px]">
                    <div className="min-w-0 text-slate-300">
                      <div className="truncate font-semibold">{shot.windowTitle ?? shot.target}</div>
                      <div className="text-slate-500">
                        {shot.width}×{shot.height} · {Math.round(shot.sizeBytes / 1024)} KB · sha256:{shot.sha256.slice(0, 12)}
                      </div>
                      <div className="text-slate-500">{new Date(shot.capturedAt).toLocaleTimeString()}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void desktopBridgeClient.deleteScreenshot(shot.captureId)}
                      className="border border-rose-500/40 px-2 py-0.5 text-rose-300 hover:bg-rose-500/15"
                    >
                      DELETE
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. GUI ACTION CONSOLE */}
      {activeTab === 'console' && (
        <div className="border border-white/8 bg-[#080a0f] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              <MousePointerClick className="h-3.5 w-3.5 text-cyan-400" />
              GUI ACTION CONSOLE
            </h2>
            <button
              type="button"
              onClick={() => void desktopBridgeClient.cancelGuiAction()}
              className="inline-flex items-center gap-1 border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200"
            >
              <ShieldAlert className="h-3 w-3" />
              CANCEL ACTIVE
            </button>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Defaults strictly to dry-run preview. Consequential actions require one-time approval. Password fields are always blocked.
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-[11px] text-slate-400">
              Action
              <select value={actionType} onChange={(e) => setActionType(e.target.value as GuiActionType)} className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100">
                <option value="click">click (InvokePattern)</option>
                <option value="type">type (ValuePattern)</option>
                <option value="select">select (SelectionItemPattern)</option>
                <option value="scroll">scroll (ScrollPattern)</option>
                <option value="menu">menu (ExpandCollapse/Invoke)</option>
                <option value="shortcut">shortcut (allowlisted)</option>
              </select>
            </label>
            <label className="text-[11px] text-slate-400">
              Window ID (HWND)
              <input value={actionWindowId} onChange={(e) => setActionWindowId(e.target.value)} placeholder="Select from Window Monitor" className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100" />
            </label>
            {actionType !== 'shortcut' && actionType !== 'menu' && (
              <label className="text-[11px] text-slate-400">
                Element ID (UIA path)
                <input value={actionElementId} onChange={(e) => setActionElementId(e.target.value)} placeholder="e.g. 0.1.2" className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100" />
              </label>
            )}
            {actionType === 'type' && (
              <label className="text-[11px] text-slate-400 sm:col-span-2">
                Text to enter (max 2,000 chars)
                <input value={actionText} onChange={(e) => setActionText(e.target.value)} className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100" />
              </label>
            )}
            {actionType === 'shortcut' && (
              <label className="text-[11px] text-slate-400">
                Allowlisted Shortcut
                <select value={actionShortcut} onChange={(e) => setActionShortcut(e.target.value)} className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100">
                  {ALLOWED_GUI_SHORTCUTS.map((sc) => (
                    <option key={sc} value={sc}>{sc}</option>
                  ))}
                </select>
              </label>
            )}
            {actionType === 'scroll' && (
              <label className="text-[11px] text-slate-400">
                Direction
                <select value={scrollDir} onChange={(e) => setScrollDir(e.target.value as ScrollDirection)} className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100">
                  <option value="up">up</option>
                  <option value="down">down</option>
                  <option value="left">left</option>
                  <option value="right">right</option>
                </select>
              </label>
            )}
            {actionType === 'menu' && (
              <label className="text-[11px] text-slate-400 sm:col-span-2">
                Menu Path (&gt; separated)
                <input value={menuPathText} onChange={(e) => setMenuPathText(e.target.value)} placeholder="File > Save" className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100" />
              </label>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] text-slate-200">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
              DRY-RUN PREVIEW (SAFE DEFAULT)
            </label>
            <button
              type="button"
              disabled={busy || !state.paired}
              onClick={() => void handleExecuteAction()}
              className="border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-40"
            >
              {dryRun ? 'PREVIEW ACTION' : 'EXECUTE (APPROVAL-GATED)'}
            </button>
          </div>

          {lastPreview && (
            <div className="mt-3 border border-white/8 bg-[#05070b] p-3 font-mono-tabular text-[10px] text-slate-300">
              <div className="font-semibold text-cyan-300">ACTION PREVIEW</div>
              <div className="mt-1">Target: {lastPreview.targetSummary} · Window: {lastPreview.windowTitle} ({lastPreview.appProfileId})</div>
              <div>Side-Effect: {lastPreview.sideEffectLevel.toUpperCase()} · Approval Required: {lastPreview.requiresApproval ? 'YES' : 'NO'}</div>
              <div className="text-slate-500">Verification: {lastPreview.verificationRule}</div>
            </div>
          )}

          {lastResult && (
            <pre className="mt-3 overflow-x-auto border border-emerald-500/30 bg-emerald-500/10 p-2.5 font-mono-tabular text-[10px] text-emerald-100">
              {lastResult}
            </pre>
          )}
        </div>
      )}

      {/* 6. INTERACTION PERMISSIONS */}
      {activeTab === 'gui_permissions' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              <Shield className="h-3.5 w-3.5 text-cyan-400" />
              INTERACTION PERMISSIONS
            </h2>
            <div className="mt-3 space-y-1.5">
              {PHASE25_INTERACTION_CAPABILITIES.map((cap: DesktopCapability) => {
                const enabled = enabledCaps.has(cap);
                return (
                  <div key={cap} className="flex items-center justify-between border border-white/6 bg-[#05070b] px-2.5 py-1.5 font-mono-tabular text-[10px]">
                    <span className="text-slate-200">{cap}</span>
                    <button
                      type="button"
                      disabled={!state.paired}
                      onClick={() => void desktopBridgeClient.setCapability(cap, !enabled)}
                      className={`border px-2 py-0.5 text-[9px] font-semibold ${
                        enabled
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                          : 'border-white/15 bg-white/[0.04] text-slate-400'
                      }`}
                    >
                      {enabled ? 'GRANTED' : 'REVOKED'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border border-white/8 bg-[#080a0f] p-4">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              PENDING GUI APPROVALS
            </h2>
            {(state.permissions?.pendingApprovals ?? []).length === 0 ? (
              <p className="mt-2 text-[11px] text-slate-500">No pending approval requests.</p>
            ) : (
              <div className="mt-2 space-y-2">
                {state.permissions!.pendingApprovals.map((appr) => (
                  <div key={appr.id} className="border border-amber-500/30 bg-amber-500/10 p-2.5 text-[10px]">
                    <div className="font-semibold text-amber-200">{appr.summary}</div>
                    <div className="mt-0.5 font-mono-tabular text-slate-300">{appr.payloadSummary}</div>
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => void desktopBridgeClient.resolveApproval(appr.id, true)} className="inline-flex items-center gap-1 border border-emerald-500/50 bg-emerald-500/20 px-2 py-0.5 font-mono-tabular text-emerald-100">
                        <ShieldCheck className="h-3 w-3" />
                        APPROVE
                      </button>
                      <button type="button" onClick={() => void desktopBridgeClient.resolveApproval(appr.id, false)} className="border border-rose-500/50 bg-rose-500/20 px-2 py-0.5 font-mono-tabular text-rose-100">
                        DENY
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 7. AUTOMATION HISTORY */}
      {activeTab === 'gui_history' && (
        <div className="border border-white/8 bg-[#080a0f] p-4">
          <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
            <History className="h-3.5 w-3.5 text-cyan-400" />
            GUI AUTOMATION HISTORY
          </h2>
          {state.guiHistory.length === 0 ? (
            <p className="mt-3 text-[11px] text-slate-500">No GUI automation events recorded yet.</p>
          ) : (
            <div className="mt-3 max-h-[28rem] space-y-1.5 overflow-y-auto">
              {state.guiHistory.map((h) => (
                <div key={h.id} className="flex flex-wrap items-start justify-between gap-2 border border-white/6 bg-[#05070b] p-2 font-mono-tabular text-[10px]">
                  <div className="min-w-0">
                    <div className="text-slate-100">
                      {h.action}{' '}
                      {h.windowTitle && <span className="text-cyan-300">· {h.windowTitle}</span>}{' '}
                      <span className="text-slate-500">({new Date(h.timestamp).toLocaleTimeString()})</span>
                    </div>
                    <div className="text-slate-400">{h.targetSummary}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {h.dryRun && <span className="border border-cyan-500/40 bg-cyan-500/10 px-1 text-[9px] text-cyan-200">DRY-RUN</span>}
                    {h.verified && <span className="border border-emerald-500/40 bg-emerald-500/10 px-1 text-[9px] text-emerald-200">VERIFIED</span>}
                    <span className={h.outcome === 'allowed' ? 'text-emerald-300' : h.outcome === 'preview' ? 'text-cyan-300' : h.outcome === 'stopped' ? 'text-amber-300' : 'text-rose-300'}>
                      {h.outcome.toUpperCase()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
