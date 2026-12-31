import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDesktopBridgeServer } from '../../desktop-bridge/server.js';
import {
  LinuxGuiAutomationAdapter,
  MacosGuiAutomationAdapter,
  WindowsGuiAutomationAdapter,
  type GuiAdapterResponse,
  type GuiAutomationAdapter,
  type RawGuiActionOutcome,
  type RawScreenshotOutput,
} from '../../desktop-bridge/guiAdapter.js';
import {
  ALL_DESKTOP_CAPABILITIES,
  PHASE25_INTERACTION_CAPABILITIES,
  type DesktopWindowInfo,
  type GuiActionRequest,
  type ScreenshotTarget,
  type UiInspectionResult,
  type WindowStateOperation,
  type WindowStateResult,
} from '../core/desktop/desktopProtocol.js';
import {
  APPLICATION_CONTROL_PROFILES,
  getApplicationProfileById,
  matchWindowToProfile,
} from '../core/desktop/appProfiles.js';
import { DESKTOP_GUI_CAPABILITY_SPECS } from '../core/desktop/desktopGuiCapabilities.js';
import { DesktopBridgeClient } from '../core/desktop/desktopBridgeClient.js';
import {
  DESKTOP_AGENT_OWNERSHIP,
  createDesktopMissionPlan,
  executeDesktopMissionPlan,
  triggerDesktopEmergencyStop,
} from '../core/desktop/desktopAgentIntegration.js';
import { securityGuard } from '../core/security.js';

/**
 * Deterministic test-double GuiAutomationAdapter strictly for testing
 * Desktop Bridge HTTP security, profiles, approvals, postconditions,
 * retention, cancellation, and agent orchestration on non-Windows CI hosts.
 * Production code NEVER uses this class.
 */
class TestHarnessGuiAdapter implements GuiAutomationAdapter {
  readonly platform = 'win32' as const;
  readonly nativeBackendName = 'Phase25 Test Harness (non-production)';
  windows = new Map<string, DesktopWindowInfo>();
  cancelCount = 0;
  forcePostconditionMismatch = false;

  constructor() {
    this.windows.set('1001', {
      windowId: '1001',
      title: 'Untitled - Notepad',
      processId: 4100,
      processName: 'notepad.exe',
      executablePath: 'C:\\Windows\\System32\\notepad.exe',
      className: 'Notepad',
      appProfileId: 'notepad',
      visible: true,
      minimized: false,
      maximized: false,
      active: true,
      responsive: true,
      bounds: { x: 100, y: 100, width: 800, height: 600 },
      capturedAt: Date.now(),
    });
    this.windows.set('2002', {
      windowId: '2002',
      title: 'Calculator',
      processId: 4200,
      processName: 'CalculatorApp.exe',
      executablePath: 'C:\\Windows\\System32\\calc.exe',
      className: 'ApplicationFrameWindow',
      appProfileId: 'calculator',
      visible: true,
      minimized: false,
      maximized: false,
      active: false,
      responsive: true,
      bounds: { x: 300, y: 200, width: 320, height: 500 },
      capturedAt: Date.now(),
    });
    this.windows.set('3003', {
      windowId: '3003',
      title: 'Unknown Admin Tool',
      processId: 9999,
      processName: 'unapproved_tool.exe',
      executablePath: 'C:\\Tools\\unapproved_tool.exe',
      className: 'CustomClass',
      appProfileId: null,
      visible: true,
      minimized: false,
      maximized: false,
      active: false,
      responsive: true,
      bounds: { x: 50, y: 50, width: 400, height: 300 },
      capturedAt: Date.now(),
    });
  }

  getSupportedOps() {
    return [...PHASE25_INTERACTION_CAPABILITIES];
  }
  getUnsupportedOps() {
    return [];
  }
  cancelActive(): boolean {
    this.cancelCount += 1;
    return true;
  }

  async listWindows(): Promise<GuiAdapterResponse<DesktopWindowInfo[]>> {
    return { ok: true, data: Array.from(this.windows.values()) };
  }
  async getActiveWindow(): Promise<GuiAdapterResponse<DesktopWindowInfo>> {
    const active = Array.from(this.windows.values()).find((w) => w.active);
    if (!active) return { ok: false, code: 'WINDOW_NOT_FOUND', message: 'No active window.' };
    return { ok: true, data: { ...active } };
  }
  async readWindow(windowId: string): Promise<GuiAdapterResponse<DesktopWindowInfo>> {
    const w = this.windows.get(windowId);
    if (!w) return { ok: false, code: 'WINDOW_NOT_FOUND', message: `Window ${windowId} not found.` };
    return { ok: true, data: { ...w } };
  }

  async setWindowState(
    windowId: string,
    operation: WindowStateOperation
  ): Promise<GuiAdapterResponse<WindowStateResult>> {
    const w = this.windows.get(windowId);
    if (!w) return { ok: false, code: 'WINDOW_NOT_FOUND', message: 'Window not found.' };
    const before = { ...w };

    if (this.forcePostconditionMismatch) {
      return {
        ok: true,
        data: {
          windowId,
          operation,
          verified: false,
          before,
          after: { ...w },
          message: 'Postcondition mismatch: window state did not change.',
        },
      };
    }

    if (operation === 'focus') {
      for (const other of this.windows.values()) other.active = false;
      w.active = true;
      w.minimized = false;
    } else if (operation === 'minimize') {
      w.minimized = true;
      w.maximized = false;
    } else if (operation === 'maximize') {
      w.maximized = true;
      w.minimized = false;
    } else if (operation === 'restore') {
      w.minimized = false;
      w.maximized = false;
    } else if (operation === 'close') {
      this.windows.delete(windowId);
      return {
        ok: true,
        data: {
          windowId,
          operation,
          verified: true,
          before,
          after: null,
          message: 'Window closed and verified.',
        },
      };
    }
    return {
      ok: true,
      data: {
        windowId,
        operation,
        verified: true,
        before,
        after: { ...w },
        message: `Window ${operation} verified.`,
      },
    };
  }

  async inspectWindow(windowId: string): Promise<GuiAdapterResponse<UiInspectionResult>> {
    const w = this.windows.get(windowId);
    if (!w) return { ok: false, code: 'WINDOW_NOT_FOUND', message: 'Window not found.' };
    return {
      ok: true,
      data: {
        window: { ...w },
        elements: [
          {
            elementId: '0',
            runtimeId: '42.1001',
            name: w.title,
            automationId: 'RootWindow',
            controlType: 'Window',
            className: w.className,
            isEnabled: true,
            isOffscreen: false,
            isPassword: false,
            bounds: w.bounds,
            supportedPatterns: [],
            childCount: 3,
            accessible: true,
            depth: 0,
          },
          {
            elementId: '0.0',
            runtimeId: '42.1002',
            name: 'Text Editor',
            automationId: 'NotepadEditor',
            controlType: 'Document',
            className: 'Edit',
            isEnabled: true,
            isOffscreen: false,
            isPassword: false,
            bounds: { x: 100, y: 140, width: 790, height: 540 },
            supportedPatterns: ['Value', 'Scroll', 'Text'],
            childCount: 0,
            accessible: true,
            depth: 1,
          },
          {
            elementId: '0.1',
            runtimeId: '42.1003',
            name: 'SuperSecretPassword123',
            automationId: 'SecretInput',
            controlType: 'Edit',
            className: 'PasswordBox',
            isEnabled: true,
            isOffscreen: false,
            isPassword: true,
            bounds: { x: 100, y: 180, width: 200, height: 24 },
            supportedPatterns: ['Value'],
            childCount: 0,
            accessible: true,
            depth: 1,
          },
          {
            elementId: '0.2',
            runtimeId: '42.1004',
            name: 'Save Button',
            automationId: 'SaveBtn',
            controlType: 'Button',
            className: 'Button',
            isEnabled: true,
            isOffscreen: false,
            isPassword: false,
            bounds: { x: 110, y: 110, width: 64, height: 24 },
            supportedPatterns: ['Invoke'],
            childCount: 0,
            accessible: true,
            depth: 1,
          },
        ],
        truncated: false,
        inaccessibleCount: 1,
        inspectedAt: Date.now(),
        notes: ['Test harness UIA inspection'],
      },
    };
  }

  async captureScreenshot(target: ScreenshotTarget, windowId?: string): Promise<GuiAdapterResponse<RawScreenshotOutput>> {
    const win = windowId ? this.windows.get(windowId) : Array.from(this.windows.values()).find((w) => w.active);
    const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    return {
      ok: true,
      data: {
        width: target === 'desktop' ? 1920 : win?.bounds.width ?? 800,
        height: target === 'desktop' ? 1080 : win?.bounds.height ?? 600,
        sizeBytes: pngBytes.length,
        sha256: crypto.createHash('sha256').update(pngBytes).digest('hex'),
        dataBase64: pngBytes.toString('base64'),
        windowId: target === 'desktop' ? undefined : win?.windowId,
        windowTitle: target === 'desktop' ? 'Desktop' : win?.title,
        capturedAt: Date.now(),
      },
    };
  }

  async executeGuiAction(req: GuiActionRequest): Promise<GuiAdapterResponse<RawGuiActionOutcome>> {
    if (req.elementId === '0.1') {
      return { ok: false, code: 'PROTECTED_CONTROL', message: 'Password control blocked.' };
    }
    return {
      ok: true,
      data: {
        verified: !this.forcePostconditionMismatch,
        message: this.forcePostconditionMismatch
          ? 'Postcondition mismatch.'
          : `Executed ${req.action} cleanly.`,
        afterState: req.action === 'type' ? { valueLength: req.text?.length ?? 0 } : undefined,
      },
    };
  }
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aetheris-p25-'));
  const harness = new TestHarnessGuiAdapter();
  const bridge = await createDesktopBridgeServer({
    port: 0,
    guiAdapter: harness,
    security: {
      authorizedDirectories: [tmpRoot],
      enabledCapabilities: [...ALL_DESKTOP_CAPABILITIES],
    },
  });

  const client = new DesktopBridgeClient();
  client.setBaseUrl(bridge.url);

  try {
    // 1. Pairing & health metadata
    await test('1. Health reports backward-compatible protocol v1.0.0 and supported GUI capabilities', async () => {
      const h = await client.checkHealth();
      assert.ok(h);
      assert.equal(h.protocolVersion, '1.0.0');
      assert.ok(h.supportedInteractionOps.includes('window.list'));
      assert.ok(h.supportedInteractionOps.includes('gui.inspect'));
      const paired = await client.pair(bridge.policy.pairingToken);
      assert.equal(paired.ok, true);
    });

    // 2. Window discovery & application profile identification
    await test('2. Enumerates top-level windows with process metadata and matches application profiles', async () => {
      const res = await client.listWindows();
      assert.equal(res.ok, true);
      assert.equal(res.data?.windows.length, 3);
      const notepad = res.data?.windows.find((w) => w.windowId === '1001');
      assert.equal(notepad?.appProfileId, 'notepad');
      const unknown = res.data?.windows.find((w) => w.windowId === '3003');
      assert.equal(unknown?.appProfileId, null);

      // Verify profile matching helper handles UWP ApplicationFrameHost for Calculator
      const uwp = matchWindowToProfile({
        processName: 'ApplicationFrameHost.exe',
        title: 'Calculator',
        className: 'ApplicationFrameWindow',
      });
      assert.equal(uwp?.id, 'calculator');
      assert.ok(APPLICATION_CONTROL_PROFILES.length >= 6);
      assert.ok(getApplicationProfileById('vscode'));
    });

    // 3. Invalid window identifiers & unauthorized applications
    await test('3. Rejects invalid window IDs and blocks unauthorized applications lacking a control profile', async () => {
      const badId = await client.readWindow('999999');
      assert.equal(badId.ok, false);
      assert.equal(badId.error?.code, 'WINDOW_NOT_FOUND');

      const unapproved = await client.setWindowState('3003', 'focus');
      assert.equal(unapproved.ok, false);
      assert.equal(unapproved.error?.code, 'PROFILE_BLOCKED');

      const inspectUnapproved = await client.inspectWindow('3003');
      assert.equal(inspectUnapproved.ok, false);
      assert.equal(inspectUnapproved.error?.code, 'PROFILE_BLOCKED');
    });

    // 4. Window focus, minimize, maximize, restore with postcondition verification
    await test('4. Window focus, minimize, maximize, and restore verify resulting window states', async () => {
      const min = await client.setWindowState('2002', 'minimize');
      assert.equal(min.ok, true);
      assert.equal(min.data?.verified, true);
      assert.equal(min.data?.after?.minimized, true);

      const max = await client.setWindowState('2002', 'maximize');
      assert.equal(max.ok, true);
      assert.equal(max.data?.after?.maximized, true);

      const rst = await client.setWindowState('2002', 'restore');
      assert.equal(rst.ok, true);
      assert.equal(rst.data?.after?.minimized, false);
      assert.equal(rst.data?.after?.maximized, false);

      const foc = await client.setWindowState('2002', 'focus');
      assert.equal(foc.ok, true);
      assert.equal(foc.data?.verified, true);
      assert.equal(foc.data?.after?.active, true);
    });

    // 5. Postcondition mismatch detection
    await test('5. Detects and honestly reports postcondition verification failure', async () => {
      harness.forcePostconditionMismatch = true;
      const res = await client.setWindowState('1001', 'minimize');
      assert.equal(res.ok, true);
      assert.equal(res.data?.verified, false);
      harness.forcePostconditionMismatch = false;
    });

    // 6. Accessibility inspection & password masking
    await test('6. UI Automation inspection returns controls and masks password fields strictly', async () => {
      const res = await client.inspectWindow('1001');
      assert.equal(res.ok, true);
      const pwd = res.data?.elements.find((e) => e.elementId === '0.1');
      assert.ok(pwd);
      assert.equal(pwd.isPassword, true);
      assert.equal(pwd.accessible, false);
      assert.equal(pwd.name, '[PROTECTED PASSWORD FIELD]');
      assert.deepEqual(pwd.supportedPatterns, []);
      assert.ok(!JSON.stringify(res.data).includes('SuperSecretPassword123'));
    });

    // 7. Screenshot permissions, capture metadata, and retention controls
    await test('7. Captures active-window & approval-gated desktop screenshots in RAM with explicit clear', async () => {
      const activeShot = await client.captureScreenshot('active_window', { retain: true });
      assert.equal(activeShot.ok, true);
      assert.ok(activeShot.data?.screenshot?.sha256);
      assert.equal(activeShot.data?.screenshot?.mimeType, 'image/png');

      // Full desktop requires explicit approval
      const reqDesktop = await client.captureScreenshot('desktop');
      assert.equal(reqDesktop.ok, true);
      assert.equal(reqDesktop.data?.approvalRequired, true);
      const apprId = reqDesktop.data!.approval!.id;
      await client.resolveApproval(apprId, true);

      const deskShot = await client.captureScreenshot('desktop', { approvalId: apprId, retain: true });
      assert.equal(deskShot.ok, true);
      assert.equal(deskShot.data?.screenshot?.width, 1920);
      assert.equal(client.getState().screenshots.length, 2);

      // Explicit deletion & clear all
      await client.deleteScreenshot(activeShot.data!.screenshot!.captureId);
      assert.equal(client.getState().screenshots.length, 1);
      await client.clearScreenshots();
      assert.equal(client.getState().screenshots.length, 0);
    });

    // 8. Default dry-run preview & approval-gated UI element interaction
    await test('8. GUI actions default to dry-run preview and require approval before live execution', async () => {
      const preview = await client.executeGuiAction({
        action: 'click',
        windowId: '1001',
        elementId: '0.2',
      });
      assert.equal(preview.ok, true);
      assert.equal(preview.data?.dryRun, true);
      assert.equal(preview.data?.preview?.requiresApproval, true);

      const gated = await client.executeGuiAction({
        action: 'click',
        windowId: '1001',
        elementId: '0.2',
        dryRun: false,
      });
      assert.equal(gated.ok, true);
      assert.equal(gated.data?.approvalRequired, true);

      const apprId = gated.data!.approval!.id;
      await client.resolveApproval(apprId, true);
      const live = await client.executeGuiAction({
        action: 'click',
        windowId: '1001',
        elementId: '0.2',
        dryRun: false,
        approvalId: apprId,
      });
      assert.equal(live.ok, true);
      assert.equal(live.data?.verified, true);
    });

    // 9. Password control typing block & shortcut allowlist enforcement
    await test('9. Blocks typing into password fields and rejects non-allowlisted shortcuts', async () => {
      const badShortcut = await client.executeGuiAction({
        action: 'shortcut',
        windowId: '1001',
        shortcut: 'Win+R',
        dryRun: false,
      });
      assert.equal(badShortcut.ok, false);
      assert.equal(badShortcut.error?.code, 'ARG_INVALID');

      const pwdGate = await client.executeGuiAction({
        action: 'type',
        windowId: '1001',
        elementId: '0.1',
        text: 'hello',
        dryRun: false,
      });
      const pwdAppr = pwdGate.data!.approval!.id;
      await client.resolveApproval(pwdAppr, true);
      const pwdLive = await client.executeGuiAction({
        action: 'type',
        windowId: '1001',
        elementId: '0.1',
        text: 'hello',
        dryRun: false,
        approvalId: pwdAppr,
      });
      assert.equal(pwdLive.ok, false);
      assert.equal(pwdLive.error?.code, 'PROTECTED_CONTROL');
    });

    // 10. Window close approval gating
    await test('10. Closing Notepad requires approval to protect unsaved work, then verifies removal', async () => {
      const reqClose = await client.setWindowState('1001', 'close');
      assert.equal(reqClose.ok, true);
      assert.equal(reqClose.data?.approvalRequired, true);
      const apprId = reqClose.data!.approval!.id;
      await client.resolveApproval(apprId, true);

      const closed = await client.setWindowState('1001', 'close', { approvalId: apprId });
      assert.equal(closed.ok, true);
      assert.equal(closed.data?.verified, true);
      assert.equal(closed.data?.after, null);
    });

    // 11. Permission revocation
    await test('11. Revoking GUI permissions immediately blocks requests', async () => {
      await client.setCapability('screenshot.active', false);
      await client.setCapability('desktop.screenshot', false);
      const blocked = await client.captureScreenshot('active_window');
      assert.equal(blocked.ok, false);
      assert.equal(blocked.error?.code, 'PERMISSION_DENIED');
      await client.setCapability('screenshot.active', true);
    });

    // 12. Cancellation & HULK emergency stop
    await test('12. Operation cancellation and HULK emergency stop halt GUI automation immediately', async () => {
      const before = harness.cancelCount;
      const cancelRes = await client.cancelGuiAction();
      assert.equal(cancelRes.ok, true);
      assert.equal(cancelRes.data?.cancelled, true);
      assert.ok(harness.cancelCount > before);

      await triggerDesktopEmergencyStop(true, client);
      const stopped = await client.listWindows();
      assert.equal(stopped.ok, false);
      assert.equal(stopped.error?.code, 'EMERGENCY_STOPPED');
      await triggerDesktopEmergencyStop(false, client);
      securityGuard.setEmergencyStop(false, 'test reset');
    });

    // 13. Agent & Mission Engine integration
    await test('13. All 9 GUI agents and Mission Engine capability specs integrate cleanly', async () => {
      const expectedAgents = ['jarvis', 'steve', 'gecko', 'veronica', 'athena', 'oracle', 'spectre', 'herald', 'hulk'];
      for (const id of expectedAgents) {
        assert.ok(DESKTOP_AGENT_OWNERSHIP.some((a) => a.agentId === id), `Missing agent ${id}`);
      }
      assert.equal(DESKTOP_GUI_CAPABILITY_SPECS.length, PHASE25_INTERACTION_CAPABILITIES.length);

      const plan = createDesktopMissionPlan(
        'Inspect Calculator',
        [
          { id: 'w1', agentId: 'gecko', capability: 'window.list', title: 'List windows', dependsOn: [], params: {} },
          { id: 'w2', agentId: 'veronica', capability: 'gui.inspect', title: 'Inspect Calculator', dependsOn: ['w1'], params: { windowId: '2002' } },
          { id: 'w3', agentId: 'steve', capability: 'gui.shortcut', title: 'Dry-run shortcut', dependsOn: ['w2'], params: { windowId: '2002', shortcut: 'Ctrl+C', dryRun: true } },
        ],
        false
      );
      const exec = await executeDesktopMissionPlan(plan, { explicitApproval: true, client });
      assert.equal(exec.success, true);
      assert.ok(client.getState().guiHistory.length > 0);
    });

    // 14. Session expiration
    await test('14. Expired sessions reject GUI requests with SESSION_EXPIRED', async () => {
      const shortBridge = await createDesktopBridgeServer({
        port: 0,
        guiAdapter: harness,
        security: { sessionTtlMs: 30, enabledCapabilities: ['window.list'] },
      });
      const shortClient = new DesktopBridgeClient();
      shortClient.setBaseUrl(shortBridge.url);
      try {
        await shortClient.pair(shortBridge.policy.pairingToken);
        await new Promise((r) => setTimeout(r, 60));
        const res = await shortClient.listWindows();
        assert.equal(res.ok, false);
        assert.equal(res.error?.code, 'SESSION_EXPIRED');
      } finally {
        await shortBridge.close();
      }
    });

    // 15. Cross-platform honesty check (real non-Windows adapters report NOT_SUPPORTED)
    await test('15. macOS, Linux, and off-Windows adapters honestly return NOT_SUPPORTED', async () => {
      const mac = new MacosGuiAutomationAdapter();
      const lin = new LinuxGuiAutomationAdapter();
      assert.equal(mac.getSupportedOps().length, 0);
      assert.equal(lin.getSupportedOps().length, 0);
      assert.equal((await mac.listWindows()).ok, false);
      assert.equal((await lin.listWindows()).ok, false);
      assert.equal((await lin.captureScreenshot('active_window')).ok, false);
      if (process.platform !== 'win32') {
        const win = new WindowsGuiAutomationAdapter();
        const res = await win.listWindows();
        assert.equal(res.ok, false);
        assert.equal(res.code, 'NOT_SUPPORTED');
      }
    });

    console.log(`\nALL PHASE 25 TESTS PASSED: ${passed}/15`);
  } finally {
    await bridge.close();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('PHASE 25 TEST FAILURE:', err);
  process.exit(1);
});
