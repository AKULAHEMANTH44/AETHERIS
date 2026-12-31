import { messageBus } from '../eventBus.js';
import { securityGuard } from '../security.js';
import { desktopBridgeClient, type DesktopBridgeClient } from '../desktop/desktopBridgeClient.js';
import {
  BROWSER_AUTOMATION_AGENTS,
  type BrowserDescriptor,
  type BrowserDownloadRecord,
  type BrowserSessionRecord,
  type CommunicationDraft,
  type FormFillPreview,
  type PageInspectionResult,
  type WebResearchReport,
  type WebWorkflowPlan,
} from './browserTypes.js';
import { browserSecurity } from './browserSecurity.js';
import { browserManager } from './browserManager.js';
import { browserSessionStore } from './browserSession.js';
import { webResearchEngine } from './webResearchEngine.js';
import { webWorkflowEngine } from './webWorkflowEngine.js';
import { formAutomationEngine } from './formAutomation.js';
import { communicationWorkflowEngine } from './communicationWorkflow.js';
import { browserDownloadManager } from './browserDownloadManager.js';

export interface BrowserAutomationSnapshot {
  browsers: BrowserDescriptor[];
  sessions: BrowserSessionRecord[];
  researchReports: WebResearchReport[];
  workflows: WebWorkflowPlan[];
  formPreviews: FormFillPreview[];
  drafts: CommunicationDraft[];
  downloads: BrowserDownloadRecord[];
  auditLog: ReturnType<typeof browserSecurity.getAuditLog>;
  emergencyStopped: boolean;
  agents: typeof BROWSER_AUTOMATION_AGENTS;
}

/**
 * Unified Phase 29 Facade coordinating the 11 designated existing Aetheris
 * agents via MessageBus and SecurityGuard without duplicating registries or DBs.
 */
export class BrowserAutomationHub {
  private listeners = new Set<() => void>();

  constructor(private readonly client: DesktopBridgeClient = desktopBridgeClient) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private emitAgent(
    fromAgentId: string,
    toAgentId: string,
    type: 'task_assign' | 'result_submit' | 'error_report' | 'cancel_signal',
    summary: string
  ): void {
    messageBus.emit({
      missionId: 'browser_automation',
      fromAgentId,
      toAgentId,
      type,
      summary,
    });
  }

  getSnapshot(): BrowserAutomationSnapshot {
    return {
      browsers: browserManager.listBrowsers(),
      sessions: browserManager.listSessions(),
      researchReports: webResearchEngine.getReports(),
      workflows: webWorkflowEngine.getPlans(),
      formPreviews: formAutomationEngine.getPreviews(),
      drafts: communicationWorkflowEngine.listDrafts(),
      downloads: browserDownloadManager.list(),
      auditLog: browserSecurity.getAuditLog(100),
      emergencyStopped: browserSecurity.isEmergencyStopped(),
      agents: BROWSER_AUTOMATION_AGENTS,
    };
  }

  async discoverBrowsers(): Promise<BrowserDescriptor[]> {
    const res = await this.client.discoverBrowsers();
    if (res.ok && res.data?.browsers) {
      browserManager.syncDiscoveredBrowsers(res.data.browsers);
      this.emitAgent('gecko', 'jarvis', 'result_submit', `Discovered ${res.data.browsers.filter((b) => b.installed).length} available browser adapter(s).`);
      this.notify();
    }
    return browserManager.listBrowsers();
  }

  async launchSession(browserId?: string, initialUrl?: string): Promise<{ ok: boolean; session?: BrowserSessionRecord; error?: string }> {
    const check = browserSecurity.assertNotEmergencyStopped();
    if (!check.ok) return { ok: false, error: check.error };

    const res = await this.client.launchBrowser({ browserId, initialUrl });
    if (res.ok && res.data?.session) {
      browserSessionStore.syncExternal(res.data.session);
      this.emitAgent('zeus', 'jarvis', 'result_submit', `Launched isolated browser session ${res.data.session.sessionId}.`);
      securityGuard.recordAudit('zeus', 'browser_launch', 'allowed', `Session ${res.data.session.sessionId} (${res.data.session.displayName}).`, 'info');
      this.notify();
      return { ok: true, session: res.data.session };
    }
    return { ok: false, error: res.error?.message ?? 'Browser launch failed.' };
  }

  async closeSession(sessionId: string): Promise<boolean> {
    const res = await this.client.closeBrowser(sessionId);
    if (res.ok) {
      browserManager.closeSession(sessionId);
      this.emitAgent('steve', 'jarvis', 'result_submit', `Closed browser session ${sessionId}.`);
      this.notify();
      return true;
    }
    return false;
  }

  async navigate(sessionId: string, url: string): Promise<{ ok: boolean; inspection?: PageInspectionResult; error?: string }> {
    const check = browserSecurity.assertNotEmergencyStopped();
    if (!check.ok) return { ok: false, error: check.error };

    const urlCheck = browserSecurity.validateUrl(url);
    if (!urlCheck.ok) {
      browserSecurity.recordAudit('hulk', 'browser.navigate', url, 'blocked', urlCheck.error);
      this.notify();
      return { ok: false, error: urlCheck.error };
    }

    const res = await this.client.navigateBrowser({ sessionId, url: urlCheck.url.href });
    if (res.ok && res.data) {
      if (res.data.session) browserSessionStore.syncExternal(res.data.session);
      if (res.data.inspection) {
        browserManager.setLastInspection(sessionId, res.data.inspection);
        this.emitAgent('veronica', 'oracle', 'result_submit', `Inspected ${res.data.inspection.url} (${res.data.inspection.headings.length} headings, ${res.data.inspection.forms.length} forms).`);
      }
      this.notify();
      return { ok: true, inspection: res.data.inspection };
    }
    return { ok: false, error: res.error?.message ?? 'Navigation failed.' };
  }

  async historyAction(sessionId: string, action: 'back' | 'forward' | 'reload'): Promise<{ ok: boolean; inspection?: PageInspectionResult; error?: string }> {
    const res = await this.client.browserHistoryAction(sessionId, action);
    if (res.ok && res.data) {
      if (res.data.session) browserSessionStore.syncExternal(res.data.session);
      if (res.data.inspection) browserManager.setLastInspection(sessionId, res.data.inspection);
      this.notify();
      return { ok: true, inspection: res.data.inspection };
    }
    return { ok: false, error: res.error?.message ?? `Browser ${action} failed.` };
  }

  async inspectPage(sessionId: string): Promise<PageInspectionResult | null> {
    const res = await this.client.inspectBrowserPage(sessionId);
    if (res.ok && res.data?.inspection) {
      browserManager.setLastInspection(sessionId, res.data.inspection);
      this.emitAgent('veronica', 'jarvis', 'result_submit', `Page inspected: ${res.data.inspection.title}`);
      this.notify();
      return res.data.inspection;
    }
    return browserManager.getLastInspection(sessionId) ?? null;
  }

  planWorkflow(rawRequest: string): WebWorkflowPlan {
    const plan = webWorkflowEngine.parseRequestToPlan(rawRequest);
    this.emitAgent('athena', 'pepper', 'result_submit', `Planned web workflow ${plan.workflowId} (${plan.steps.length} step(s), valid=${plan.valid}).`);
    this.notify();
    return plan;
  }

  async engageEmergencyStop(engaged: boolean): Promise<void> {
    browserSecurity.setEmergencyStop(engaged, 'hulk');
    if (engaged) {
      browserManager.shutdownAll('Halted by HULK emergency stop.');
      this.emitAgent('hulk', 'jarvis', 'cancel_signal', 'HULK emergency stop halted all browser automation sessions.');
      securityGuard.recordAudit('hulk', 'browser_emergency_stop', 'stopped', 'All browser sessions locked.', 'critical');
    } else {
      this.emitAgent('hulk', 'jarvis', 'result_submit', 'HULK browser emergency stop released.');
    }
    await this.client.setEmergencyStop(engaged);
    this.notify();
  }
}

export const browserAutomationHub = new BrowserAutomationHub();
