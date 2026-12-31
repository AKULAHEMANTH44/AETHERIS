import {
  AETHERIS_ARCHIVE_VERSION,
  AETHERIS_COMPAT_VERSION,
  AETHERIS_PROJECT_ARCHIVE_FORMAT,
  type ArchiveCategory,
  type ArchiveManifest,
  type ArchiveSectionPayloads,
  type ProjectArchiveEnvelope,
  type ProjectRecord,
} from './projectWorkspace';
import { canonicalStringify, sha256Canonical } from './checksum';

export async function buildSignedArchiveEnvelope(params: {
  scope: ArchiveManifest['scope'];
  data: ArchiveSectionPayloads;
  projectMeta?: ProjectRecord;
  sourceIdentifiers?: string[];
  exportedAtIso?: string;
}): Promise<{ envelope: ProjectArchiveEnvelope; json: string; byteSize: number }> {
  const orderedCategories: ArchiveCategory[] = [
    'projects',
    'goals',
    'missions',
    'preferences',
    'knowledgeSnapshot',
    'conversations',
  ];

  const includedCategories: ArchiveCategory[] = [];
  const recordCounts: Partial<Record<ArchiveCategory, number>> = {};
  const sectionChecksums: Partial<Record<ArchiveCategory, string>> = {};
  const normalizedData: ArchiveSectionPayloads = {};

  for (const cat of orderedCategories) {
    const arr = params.data[cat];
    if (!Array.isArray(arr)) continue;
    // Deterministically sort records by id for reproducible serialization
    const sorted = [...arr].sort((a, b) =>
      String((a as { id?: string }).id ?? '').localeCompare(
        String((b as { id?: string }).id ?? '')
      )
    );
    (normalizedData as Record<string, unknown>)[cat] = sorted;
    includedCategories.push(cat);
    recordCounts[cat] = sorted.length;
    sectionChecksums[cat] = await sha256Canonical(sorted);
  }

  const payloadChecksum = await sha256Canonical(normalizedData);

  const manifestWithoutArchiveChecksum: Omit<ArchiveManifest, 'archiveChecksum'> = {
    format: AETHERIS_PROJECT_ARCHIVE_FORMAT,
    version: AETHERIS_ARCHIVE_VERSION,
    appCompatibility: AETHERIS_COMPAT_VERSION,
    exportedAt: params.exportedAtIso ?? new Date().toISOString(),
    scope: params.scope,
    ...(params.projectMeta
      ? {
          projectMeta: {
            id: params.projectMeta.id,
            name: params.projectMeta.name,
            status: params.projectMeta.status,
          },
        }
      : {}),
    includedCategories,
    recordCounts,
    sourceIdentifiers: Array.from(
      new Set(params.sourceIdentifiers ?? ['aetheris_local_db'])
    ).sort(),
    sectionChecksums,
    payloadChecksum,
  };

  const archiveChecksum = await sha256Canonical({
    manifest: manifestWithoutArchiveChecksum,
    data: normalizedData,
  });

  const envelope: ProjectArchiveEnvelope = {
    manifest: {
      ...manifestWithoutArchiveChecksum,
      archiveChecksum,
    },
    data: normalizedData,
  };

  const json = canonicalStringify(envelope);
  const byteSize = new TextEncoder().encode(json).byteLength;

  return { envelope, json, byteSize };
}

/**
 * Generates a readable, deterministic Markdown report from an archive envelope.
 * Never fabricates missing values or hides limitations.
 */
export function renderArchiveMarkdownReport(envelope: ProjectArchiveEnvelope): string {
  const { manifest, data } = envelope;
  const lines: string[] = [
    `# Aetheris Local Project Export Report`,
    '',
    `- **Format:** ${manifest.format} (v${manifest.version})`,
    `- **Compatibility:** ${manifest.appCompatibility}`,
    `- **Scope:** ${manifest.scope}`,
    `- **Exported At:** ${manifest.exportedAt}`,
    `- **Payload SHA-256:** \`${manifest.payloadChecksum}\``,
    `- **Archive SHA-256:** \`${manifest.archiveChecksum}\``,
    `- **Categories:** ${manifest.includedCategories.join(', ') || 'none'}`,
    '',
  ];

  if (data.projects && data.projects.length > 0) {
    lines.push('## Projects', '');
    for (const p of data.projects) {
      lines.push(`### ${p.name} (${p.status.toUpperCase()})`);
      lines.push(`- ID: \`${p.id}\``);
      if (p.description) lines.push(`- Description: ${p.description}`);
      lines.push(
        `- Linked: ${p.goalIds.length} goal(s), ${p.missionIds.length} mission(s), ${p.knowledgeRecordIds.length} knowledge ref(s), ${p.preferenceIds.length} preference(s)`
      );
      if (p.tags.length > 0) lines.push(`- Tags: ${p.tags.join(', ')}`);
      lines.push('');
    }
  }

  if (data.goals && data.goals.length > 0) {
    lines.push('## Goals & Milestones', '');
    for (const g of data.goals) {
      const done = g.milestones.filter((m) => m.done).length;
      lines.push(`- **${g.title}** [${g.status}] (${done}/${g.milestones.length} milestones)${g.dueDateIso ? ` · due ${g.dueDateIso}` : ''}`);
      for (const ms of g.milestones) {
        lines.push(`  - [${ms.done ? 'x' : ' '}] ${ms.title}`);
      }
    }
    lines.push('');
  }

  if (data.missions && data.missions.length > 0) {
    lines.push('## Mission Reports', '');
    for (const m of data.missions) {
      lines.push(`### ${m.title} (${m.status.toUpperCase()})`);
      lines.push(`- ID: \`${m.id}\` · Category: ${m.category} · Dry-Run: ${Boolean(m.dryRun)}`);
      if (m.finalReport) {
        lines.push(`- Summary: ${m.finalReport.summary}`);
      }
      lines.push('');
    }
  }

  if (data.preferences && data.preferences.length > 0) {
    lines.push('## Approved Preferences', '');
    for (const pref of data.preferences) {
      lines.push(`- \`${pref.key}\`: ${pref.value} (approved=${pref.approved})`);
    }
    lines.push('');
  }

  if (data.knowledgeSnapshot && data.knowledgeSnapshot.length > 0) {
    lines.push('## Knowledge Index Snapshot', '');
    for (const k of data.knowledgeSnapshot) {
      lines.push(`- [${k.sourceType.toUpperCase()}] **${k.sourceName}** (${k.location}) · hash \`${k.contentHash}\``);
    }
    lines.push('');
  }

  if (data.conversations && data.conversations.length > 0) {
    lines.push('## Conversations (Explicitly Included)', '');
    for (const conv of data.conversations) {
      lines.push(`- **${conv.title}** (${conv.entries.length} entries)`);
    }
    lines.push('');
  }

  lines.push(
    '---',
    '*Generated locally by Aetheris with zero external LLMs, API keys, or cloud services.*'
  );
  return lines.join('\n');
}
