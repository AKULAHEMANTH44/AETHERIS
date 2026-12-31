/**
 * Aetheris Phase 45 — Workspace Area Manager.
 * Describes the 9 canonical workspace areas and computes live item counts from actual engines.
 */

import { ALL_WORKSPACE_AREAS, type WorkspaceAreaId } from './digitalWorkspaceEngine';

export interface WorkspaceAreaSummary {
  areaId: WorkspaceAreaId;
  label: string;
  description: string;
  itemCount: number;
}

const AREA_META: Record<WorkspaceAreaId, { label: string; description: string }> = {
  documents: { label: 'Documents', description: 'Templates, drafts, validated TXT/MD/JSON/CSV docs, and versions.' },
  files: { label: 'Files & Folders', description: 'Authorized local file index, duplicate checks, and organization plans.' },
  research: { label: 'Research', description: 'Evidence-backed collections, citations, and freshness warnings.' },
  tasks: { label: 'Tasks & Projects', description: 'Tasks, dependencies, priorities, milestones, and completion evidence.' },
  schedules: { label: 'Schedules & Reminders', description: 'Timezone-aware calendar events and local reminders.' },
  workflows: { label: 'Application Workflows', description: 'Reusable workflows built from validated Phase 43 skills.' },
  communications: { label: 'Communication Drafts', description: 'Approval-gated communication drafts (no unsolicited sends).' },
  knowledge: { label: 'Knowledge & Skills', description: 'Verified knowledge index and approved procedural skills.' },
  activity: { label: 'Activity & History', description: 'Redacted, checksummed workspace audit trail.' },
};

export class WorkspaceAreaManager {
  buildSummaries(counts: Partial<Record<WorkspaceAreaId, number>>): WorkspaceAreaSummary[] {
    return ALL_WORKSPACE_AREAS.map((areaId) => ({
      areaId,
      label: AREA_META[areaId].label,
      description: AREA_META[areaId].description,
      itemCount: counts[areaId] ?? 0,
    }));
  }
}

export const workspaceAreaManager = new WorkspaceAreaManager();
