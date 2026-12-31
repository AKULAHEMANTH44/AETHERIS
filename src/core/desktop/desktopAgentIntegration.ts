import { messageBus } from '../eventBus';
import { securityGuard } from '../security';
import type { DesktopCapability } from './desktopProtocol';
import { desktopBridgeClient } from './desktopBridgeClient';

export interface DesktopAgentRoleAssignment {
  agentId: string;
  agentName: string;
  role: string;
  capabilities: DesktopCapability[];
}

/**
 * Maps the 10 designated existing Aetheris agents to real desktop bridge
 * operations. Reuses the existing 21-agent registry, MessageBus, and
 * SecurityGuard — creates ZERO duplicate agents or orchestrators.
 */
export const DESKTOP_AGENT_OWNERSHIP: DesktopAgentRoleAssignment[] = [
  {
    agentId: 'jarvis',
    agentName: 'JARVIS',
    role: 'Central desktop & GUI request coordination',
    capabilities: ['apps.discover', 'apps.launch', 'fs.list', 'fs.read', 'window.list', 'window.read'],
  },
  {
    agentId: 'gecko',
    agentName: 'GECKO',
    role: 'Window, process, and application diagnostics',
    capabilities: ['apps.discover', 'fs.stat', 'terminal.execute', 'window.list', 'window.read'],
  },
  {
    agentId: 'steve',
    agentName: 'STEVE',
    role: 'Approved desktop & GUI operations',
    capabilities: [
      'apps.launch', 'fs.write', 'fs.mkdir', 'fs.copy', 'fs.move',
      'window.focus', 'window.minimize', 'window.restore', 'window.maximize', 'window.close',
      'gui.click', 'gui.type', 'gui.select', 'gui.scroll', 'gui.menu', 'gui.shortcut',
    ],
  },
  {
    agentId: 'zeus',
    agentName: 'ZEUS',
    role: 'Bridge infrastructure & health',
    capabilities: ['apps.discover', 'terminal.execute'],
  },
  {
    agentId: 'veronica',
    agentName: 'VERONICA',
    role: 'Development app & UIA inspection',
    capabilities: ['fs.read', 'fs.stat', 'terminal.execute', 'window.list', 'window.read', 'gui.inspect'],
  },
  {
    agentId: 'oracle',
    agentName: 'ORACLE',
    role: 'Authorized file & UI information retrieval',
    capabilities: ['fs.list', 'fs.read', 'fs.stat', 'window.read', 'gui.inspect'],
  },
  {
    agentId: 'athena',
    agentName: 'ATHENA',
    role: 'Deterministic desktop & GUI planning',
    capabilities: ['apps.discover', 'fs.list', 'window.list', 'gui.inspect'],
  },
  {
    agentId: 'spectre',
    agentName: 'SPECTRE',
    role: 'Permission-controlled window & screenshot monitoring',
    capabilities: ['desktop.window.read', 'desktop.screenshot', 'window.list', 'window.read', 'screenshot.active', 'screenshot.desktop'],
  },
  {
    agentId: 'herald',
    agentName: 'HERALD',
    role: 'Desktop notifications & alerts',
    capabilities: ['desktop.window.read', 'window.read'],
  },
  {
    agentId: 'hulk',
    agentName: 'HULK',
    role: 'Emergency stop, cancellation & recovery',
    capabilities: ['apps.launch', 'terminal.execute', 'window.close'],
  },
];

export interface DesktopMissionStep {
  id: string;
  agentId: string;
  capability: DesktopCapability;
  title: string;
  dependsOn: string[];
  params: Record<string, unknown>;
  status: 'planned' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled';
  outputSummary?: string;
  error?: string;
}

export interface DesktopMissionPlan {
  missionId: string;
  title: string;
  dryRun: boolean;
  approved: boolean;
  cancelled: boolean;
  steps: DesktopMissionStep[];
  createdAt: number;
}

/** Validates acyclic DAG dependencies deterministically before execution. */
export function validateDesktopMissionDag(steps: DesktopMissionStep[]): {
  valid: boolean;
  order: string[];
  errors: string[];
} {
  const errors: string[] = [];
  const byId = new Map<string, DesktopMissionStep>();
  for (const s of steps) {
    if (byId.has(s.id)) errors.push(`Duplicate step ID "${s.id}".`);
    byId.set(s.id, s);
  }
  for (const s of steps) {
    for (const dep of s.dependsOn) {
      if (!byId.has(dep)) errors.push(`Step "${s.id}" depends on missing step "${dep}".`);
      if (dep === s.id) errors.push(`Step "${s.id}" cannot depend on itself.`);
    }
  }
  if (errors.length > 0) return { valid: false, order: [], errors };

  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const s of steps) {
    inDegree.set(s.id, s.dependsOn.length);
    for (const dep of s.dependsOn) {
      const next = adj.get(dep) ?? [];
      next.push(s.id);
      adj.set(dep, next);
    }
  }

  const queue = steps.filter((s) => s.dependsOn.length === 0).map((s) => s.id);
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const nxt of adj.get(id) ?? []) {
      const deg = (inDegree.get(nxt) ?? 0) - 1;
      inDegree.set(nxt, deg);
      if (deg === 0) queue.push(nxt);
    }
  }
  if (order.length !== steps.length) {
    return { valid: false, order: [], errors: ['Circular dependency detected in desktop mission DAG.'] };
  }
  return { valid: true, order, errors: [] };
}

export function createDesktopMissionPlan(
  title: string,
  steps: Omit<DesktopMissionStep, 'status'>[],
  dryRun = true
): DesktopMissionPlan {
  const missionId = `dmis_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const plan: DesktopMissionPlan = {
    missionId,
    title,
    dryRun,
    approved: false,
    cancelled: false,
    steps: steps.map((s) => ({ ...s, status: 'planned' })),
    createdAt: Date.now(),
  };

  messageBus.emit({
    missionId,
    fromAgentId: 'athena',
    toAgentId: 'jarvis',
    type: 'result_submit',
    summary: `Planned desktop mission "${title}" (${plan.steps.length} step(s), dryRun=${dryRun}).`,
  });
  return plan;
}

/**
 * Executes an approved desktop mission DAG strictly through `desktopBridgeClient`,
 * enforcing SecurityGuard emergency stop, capability permissions, agent ownership,
 * dry-run previews, postcondition verification, cancellation, and MessageBus tracing.
 */
export async function executeDesktopMissionPlan(
  plan: DesktopMissionPlan,
  options: { explicitApproval: boolean; client?: typeof desktopBridgeClient }
): Promise<{
  success: boolean;
  plan: DesktopMissionPlan;
  errors: string[];
}> {
  const client = options.client ?? desktopBridgeClient;
  const errors: string[] = [];

  const dag = validateDesktopMissionDag(plan.steps);
  if (!dag.valid) {
    return { success: false, plan, errors: dag.errors };
  }

  if (securityGuard.isEmergencyStopped()) {
    securityGuard.recordAudit('hulk', `desktop_mission_blocked:${plan.missionId}`, 'stopped', 'Emergency stop active.', 'blocked');
    return {
      success: false,
      plan,
      errors: ['HULK emergency stop is active. Desktop mission blocked.'],
    };
  }

  if (!plan.dryRun && !options.explicitApproval) {
    for (const step of plan.steps) step.status = 'awaiting_approval';
    return {
      success: false,
      plan,
      errors: ['Explicit user approval is required to execute a live desktop mission.'],
    };
  }

  plan.approved = options.explicitApproval;

  for (const stepId of dag.order) {
    if (plan.cancelled || securityGuard.isEmergencyStopped()) {
      const s = plan.steps.find((x) => x.id === stepId)!;
      s.status = 'cancelled';
      s.error = 'Mission cancelled or emergency stopped.';
      errors.push(s.error);
      continue;
    }

    const step = plan.steps.find((x) => x.id === stepId)!;
    const owner = DESKTOP_AGENT_OWNERSHIP.find((a) => a.agentId === step.agentId);
    if (!owner || !owner.capabilities.includes(step.capability)) {
      step.status = 'failed';
      step.error = `Agent "${step.agentId}" is not authorized for "${step.capability}".`;
      errors.push(step.error);
      break;
    }

    messageBus.emit({
      missionId: plan.missionId,
      fromAgentId: 'jarvis',
      toAgentId: step.agentId,
      type: 'task_assign',
      summary: `${step.title} (${step.capability})`,
    });

    if (plan.dryRun) {
      step.status = 'completed';
      step.outputSummary = `[DRY-RUN] Verified agent ${owner.agentName} can request ${step.capability}.`;
      continue;
    }

    try {
      let ok = false;
      let summary = '';
      if (step.capability === 'apps.discover') {
        const res = await client.discoverApps();
        ok = res.ok;
        summary = res.ok ? `Discovered ${res.data?.apps.length ?? 0} apps.` : res.error?.message ?? 'Failed.';
      } else if (step.capability === 'fs.list') {
        const res = await client.listDirectory(String(step.params.path ?? ''));
        ok = res.ok;
        summary = res.ok ? `Listed ${res.data?.entries.length ?? 0} entries.` : res.error?.message ?? 'Failed.';
      } else if (step.capability === 'fs.read') {
        const res = await client.readFile(String(step.params.path ?? ''));
        ok = res.ok;
        summary = res.ok ? `Read ${res.data?.sizeBytes ?? 0} bytes.` : res.error?.message ?? 'Failed.';
      } else if (step.capability === 'fs.mkdir') {
        const res = await client.makeDirectory(String(step.params.path ?? ''));
        ok = res.ok;
        summary = res.ok ? `Created directory.` : res.error?.message ?? 'Failed.';
      } else if (step.capability === 'fs.write') {
        const res = await client.writeFile(
          String(step.params.path ?? ''),
          String(step.params.content ?? ''),
          Boolean(step.params.overwrite),
          step.params.approvalId ? String(step.params.approvalId) : undefined
        );
        ok = res.ok && Boolean(res.data?.written);
        summary = ok
          ? `Wrote file cleanly.`
          : res.data?.approvalRequired
            ? 'Pending approval before overwriting existing file.'
            : res.error?.message ?? 'Failed.';
      } else if (step.capability === 'terminal.execute') {
        const res = await client.executeTerminal({
          commandId: String(step.params.commandId ?? ''),
          args: Array.isArray(step.params.args) ? step.params.args.map(String) : [],
          cwd: String(step.params.cwd ?? ''),
          dryRun: Boolean(step.params.dryRun),
          approvalId: step.params.approvalId ? String(step.params.approvalId) : undefined,
        });
        ok = res.ok && res.data?.exitCode === 0;
        summary = ok
          ? `Command succeeded (${res.data?.durationMs ?? 0}ms).`
          : res.data?.approvalRequired
            ? 'Approval required before command execution.'
            : res.error?.message ?? 'Command failed.';
      } else if (step.capability === 'window.list') {
        const res = await client.listWindows();
        ok = res.ok;
        summary = res.ok ? `Enumerated ${res.data?.windows.length ?? 0} window(s).` : res.error?.message ?? 'Failed.';
      } else if (step.capability === 'window.read') {
        const res = await client.readWindow(String(step.params.windowId ?? ''));
        ok = res.ok;
        summary = res.ok ? `Read window "${res.data?.window.title ?? ''}".` : res.error?.message ?? 'Failed.';
      } else if (
        step.capability === 'window.focus' ||
        step.capability === 'window.minimize' ||
        step.capability === 'window.restore' ||
        step.capability === 'window.maximize' ||
        step.capability === 'window.close'
      ) {
        const op = step.capability.replace('window.', '') as 'focus' | 'minimize' | 'restore' | 'maximize' | 'close';
        const res = await client.setWindowState(String(step.params.windowId ?? ''), op, {
          dryRun: Boolean(step.params.dryRun),
          approvalId: step.params.approvalId ? String(step.params.approvalId) : undefined,
        });
        ok = res.ok && (Boolean(res.data?.dryRun) || Boolean(res.data?.verified));
        summary = res.data?.approvalRequired
          ? `Approval required to ${op} window.`
          : res.ok
            ? res.data?.message ?? `Executed ${step.capability}.`
            : res.error?.message ?? 'Failed.';
      } else if (step.capability === 'gui.inspect') {
        const res = await client.inspectWindow(String(step.params.windowId ?? ''));
        ok = res.ok;
        summary = res.ok
          ? `Inspected ${res.data?.elements.length ?? 0} UI element(s).`
          : res.error?.message ?? 'Failed.';
      } else if (step.capability === 'screenshot.active' || step.capability === 'screenshot.desktop') {
        const target = step.capability === 'screenshot.desktop' ? 'desktop' : step.params.windowId ? 'window' : 'active_window';
        const res = await client.captureScreenshot(target, {
          windowId: step.params.windowId ? String(step.params.windowId) : undefined,
          approvalId: step.params.approvalId ? String(step.params.approvalId) : undefined,
        });
        ok = res.ok && Boolean(res.data?.screenshot);
        summary = res.data?.approvalRequired
          ? 'Approval required before full desktop screenshot.'
          : ok
            ? `Captured ${res.data?.screenshot?.width}x${res.data?.screenshot?.height} screenshot.`
            : res.error?.message ?? 'Failed.';
      } else if (step.capability.startsWith('gui.')) {
        const action = step.capability.replace('gui.', '') as 'click' | 'type' | 'select' | 'scroll' | 'menu' | 'shortcut';
        const res = await client.executeGuiAction({
          action,
          windowId: String(step.params.windowId ?? ''),
          elementId: step.params.elementId ? String(step.params.elementId) : undefined,
          elementName: step.params.elementName ? String(step.params.elementName) : undefined,
          text: typeof step.params.text === 'string' ? step.params.text : undefined,
          shortcut: typeof step.params.shortcut === 'string' ? step.params.shortcut : undefined,
          scrollDirection: step.params.scrollDirection as 'up' | 'down' | 'left' | 'right' | undefined,
          menuPath: Array.isArray(step.params.menuPath) ? step.params.menuPath.map(String) : undefined,
          dryRun: step.params.dryRun !== false,
          approvalId: step.params.approvalId ? String(step.params.approvalId) : undefined,
        });
        ok = res.ok && (Boolean(res.data?.dryRun) || Boolean(res.data?.verified));
        summary = res.data?.approvalRequired
          ? `Approval required before ${step.capability}.`
          : res.ok
            ? res.data?.message ?? `Completed ${step.capability}.`
            : res.error?.message ?? 'Failed.';
      } else {
        ok = false;
        summary = `Operation "${step.capability}" requires manual UI approval or is NOT_SUPPORTED.`;
      }

      if (!ok) {
        step.status = 'failed';
        step.error = summary;
        errors.push(summary);
        messageBus.emit({
          missionId: plan.missionId,
          fromAgentId: step.agentId,
          toAgentId: 'jarvis',
          type: 'error_report',
          summary,
        });
        break;
      }

      step.status = 'completed';
      step.outputSummary = summary;
      messageBus.emit({
        missionId: plan.missionId,
        fromAgentId: step.agentId,
        toAgentId: 'jarvis',
        type: 'result_submit',
        summary,
      });
    } catch (err) {
      step.status = 'failed';
      step.error = err instanceof Error ? err.message : 'Unexpected desktop step error.';
      errors.push(step.error);
      break;
    }
  }

  const allCompleted = plan.steps.every((s) => s.status === 'completed');
  securityGuard.recordAudit(
    'jarvis',
    `desktop_mission_${allCompleted ? 'completed' : 'halted'}:${plan.missionId}`,
    allCompleted ? 'allowed' : 'error',
    `Mission "${plan.title}" finished with ${errors.length} error(s).`,
    allCompleted ? 'info' : 'warning'
  );
  return { success: allCompleted && errors.length === 0, plan, errors };
}

/** Coordinates HULK emergency stop across both Aetheris and the Desktop Bridge. */
export async function triggerDesktopEmergencyStop(
  engaged: boolean,
  client: typeof desktopBridgeClient = desktopBridgeClient
): Promise<void> {
  securityGuard.setEmergencyStop(engaged, 'HULK desktop emergency stop');
  messageBus.emit({
    missionId: 'emergency_stop',
    fromAgentId: 'hulk',
    toAgentId: 'jarvis',
    type: 'cancel_signal',
    summary: engaged
      ? 'HULK engaged desktop bridge emergency stop.'
      : 'HULK released desktop bridge emergency stop.',
  });
  if (client.getState().paired) {
    await client.setEmergencyStop(engaged);
  }
}
