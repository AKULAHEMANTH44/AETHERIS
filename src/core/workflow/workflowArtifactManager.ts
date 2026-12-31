import { computeBackupChecksum } from '../quality/debuggingEngine';
import { redactSensitiveText } from '../runtime/runtimeLogger';
import type { WorkflowArtifact } from './workflowSpecification';

/**
 * Workflow Artifact Manager (Phase 34).
 * Tracks checksummed local outputs with secret redaction and safe export/import
 * that never exposes private agent namespaces or raw credentials.
 */
export class WorkflowArtifactManager {
  private artifacts: WorkflowArtifact[] = [];

  record(params: {
    workflowId: string;
    nodeId: string;
    kind: WorkflowArtifact['kind'];
    name: string;
    content: string;
  }): WorkflowArtifact {
    const safeContent = redactSensitiveText(params.content).text;
    const artifact: WorkflowArtifact = {
      artifactId: `wart_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      workflowId: params.workflowId,
      nodeId: params.nodeId,
      kind: params.kind,
      name: params.name,
      checksum: computeBackupChecksum(safeContent),
      sizeBytes: new TextEncoder().encode(safeContent).length,
      preview: safeContent.slice(0, 400),
      createdAt: Date.now(),
    };
    this.artifacts.unshift(artifact);
    if (this.artifacts.length > 300) this.artifacts.pop();
    return { ...artifact };
  }

  forWorkflow(workflowId: string): WorkflowArtifact[] {
    return this.artifacts.filter((a) => a.workflowId === workflowId).map((a) => ({ ...a }));
  }

  listAll(): WorkflowArtifact[] {
    return this.artifacts.map((a) => ({ ...a }));
  }

  exportSafeManifest(workflowId: string): string {
    const items = this.forWorkflow(workflowId).map((a) => ({
      artifactId: a.artifactId,
      kind: a.kind,
      name: a.name,
      checksum: a.checksum,
      sizeBytes: a.sizeBytes,
      preview: redactSensitiveText(a.preview).text,
      createdAt: a.createdAt,
    }));
    return JSON.stringify({ workflowId, exportedAt: Date.now(), artifacts: items }, null, 2);
  }

  verifyIntegrity(artifactId: string, actualContent: string): boolean {
    const found = this.artifacts.find((a) => a.artifactId === artifactId);
    if (!found) return false;
    return found.checksum === computeBackupChecksum(redactSensitiveText(actualContent).text);
  }

  clear(): void {
    this.artifacts = [];
  }
}

export const workflowArtifactManager = new WorkflowArtifactManager();
