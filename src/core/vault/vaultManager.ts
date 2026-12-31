import { localStore } from '../storage';
import { securityGuard } from '../security';
import { projectManager } from '../workspace/projectManager';
import {
  VAULT_LIMITS,
  type CheckpointEntry,
  type DeltaHistoryEntry,
  type VaultStateMetadata,
} from './vaultTypes';

const VAULT_STATE_KEY = 'vault_state';
const VAULT_DELTAS_KEY = 'vault_deltas';
const VAULT_CHECKPOINTS_KEY = 'vault_checkpoints';

interface StoredVaultStateDoc {
  id: string;
  state: VaultStateMetadata;
  updatedAt: number;
}

interface StoredDeltaHistoryDoc {
  id: string;
  items: DeltaHistoryEntry[];
  updatedAt: number;
}

interface StoredCheckpointsDoc {
  id: string;
  items: CheckpointEntry[];
  updatedAt: number;
}

const DEFAULT_VAULT_STATE: VaultStateMetadata = {
  lastFullBackupAt: null,
  lastFullArchiveId: null,
  lastFullArchiveChecksum: null,
  lastSequence: 0,
  lastDeltaAt: null,
  lastCheckpointAt: null,
  encryptedExportsCount: 0,
  decryptedImportsCount: 0,
};

/**
 * Coordinates local vault metadata, delta history, and checkpoint persistence
 * inside existing IndexedDB `aetheris_local_db` -> `settings` store.
 * NEVER stores plaintext passphrases, derived keys, or decrypted secrets.
 */
export class VaultManager {
  private state: VaultStateMetadata = { ...DEFAULT_VAULT_STATE };
  private deltas: DeltaHistoryEntry[] = [];
  private checkpoints: CheckpointEntry[] = [];
  private hydrated = false;
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    try {
      const sDoc = await localStore.get<StoredVaultStateDoc>('settings', VAULT_STATE_KEY);
      if (sDoc?.state) {
        this.state = { ...DEFAULT_VAULT_STATE, ...sDoc.state };
      }
    } catch {
      this.state = { ...DEFAULT_VAULT_STATE };
    }
    try {
      const dDoc = await localStore.get<StoredDeltaHistoryDoc>('settings', VAULT_DELTAS_KEY);
      if (dDoc && Array.isArray(dDoc.items)) {
        this.deltas = dDoc.items.slice(0, VAULT_LIMITS.MAX_DELTA_HISTORY);
      }
    } catch {
      this.deltas = [];
    }
    try {
      const cDoc = await localStore.get<StoredCheckpointsDoc>('settings', VAULT_CHECKPOINTS_KEY);
      if (cDoc && Array.isArray(cDoc.items)) {
        this.checkpoints = cDoc.items.slice(0, VAULT_LIMITS.MAX_CHECKPOINTS);
      }
    } catch {
      this.checkpoints = [];
    }
    this.hydrated = true;
    this.notify();
  }

  private async persistState(): Promise<void> {
    await localStore.put('settings', {
      id: VAULT_STATE_KEY,
      state: this.state,
      updatedAt: Date.now(),
    });
    this.notify();
  }

  private async persistDeltas(): Promise<void> {
    this.deltas = this.deltas.slice(0, VAULT_LIMITS.MAX_DELTA_HISTORY);
    await localStore.put('settings', {
      id: VAULT_DELTAS_KEY,
      items: this.deltas,
      updatedAt: Date.now(),
    });
    this.notify();
  }

  private async persistCheckpoints(): Promise<void> {
    this.checkpoints = this.checkpoints.slice(0, VAULT_LIMITS.MAX_CHECKPOINTS);
    await localStore.put('settings', {
      id: VAULT_CHECKPOINTS_KEY,
      items: this.checkpoints,
      updatedAt: Date.now(),
    });
    this.notify();
  }

  getState(): VaultStateMetadata {
    return { ...this.state };
  }

  getDeltaHistory(): DeltaHistoryEntry[] {
    return [...this.deltas].sort((a, b) => b.createdAt - a.createdAt);
  }

  getCheckpoints(): CheckpointEntry[] {
    return [...this.checkpoints].sort((a, b) => b.createdAt - a.createdAt);
  }

  async recordFullBackup(params: {
    archiveId: string;
    archiveChecksum: string;
    byteSize: number;
    label: string;
    encrypted: boolean;
    categories: DeltaHistoryEntry['categories'];
    addedCount: number;
  }): Promise<DeltaHistoryEntry> {
    await this.hydrate();
    const now = Date.now();
    this.state.lastFullBackupAt = now;
    this.state.lastFullArchiveId = params.archiveId;
    this.state.lastFullArchiveChecksum = params.archiveChecksum;
    this.state.lastSequence = 0;
    if (params.encrypted) {
      this.state.encryptedExportsCount += 1;
    }

    const entry: DeltaHistoryEntry = {
      deltaId: params.archiveId,
      baseArchiveId: params.archiveId,
      baseArchiveChecksum: params.archiveChecksum,
      sequence: 0,
      createdAt: now,
      kind: 'full_base',
      label: params.label,
      addedCount: params.addedCount,
      modifiedCount: 0,
      deletedCount: 0,
      byteSize: params.byteSize,
      checksum: params.archiveChecksum,
      encrypted: params.encrypted,
      categories: params.categories,
    };

    this.deltas.unshift(entry);
    await Promise.all([this.persistState(), this.persistDeltas()]);
    return entry;
  }

  async recordDeltaExport(entry: DeltaHistoryEntry): Promise<void> {
    await this.hydrate();
    this.state.lastDeltaAt = entry.createdAt;
    this.state.lastSequence = Math.max(this.state.lastSequence, entry.sequence);
    if (entry.encrypted) {
      this.state.encryptedExportsCount += 1;
    }
    this.deltas.unshift(entry);
    await Promise.all([this.persistState(), this.persistDeltas()]);
  }

  async recordDecryptedImport(): Promise<void> {
    await this.hydrate();
    this.state.decryptedImportsCount += 1;
    await this.persistState();
  }

  async saveCheckpoint(entry: CheckpointEntry): Promise<void> {
    await this.hydrate();
    this.checkpoints.unshift(entry);
    this.state.lastCheckpointAt = entry.createdAt;
    await Promise.all([this.persistCheckpoints(), this.persistState()]);
    securityGuard.recordAudit(
      'user',
      `vault_checkpoint:${entry.id}`,
      'allowed',
      `Saved ${entry.reason} checkpoint "${entry.label}" (${(entry.byteSize / 1024).toFixed(1)} KB, SHA-256 verified).`,
      'info'
    );
  }

  async deleteCheckpoint(id: string): Promise<boolean> {
    await this.hydrate();
    const before = this.checkpoints.length;
    this.checkpoints = this.checkpoints.filter((c) => c.id !== id);
    if (this.checkpoints.length === before) return false;
    await this.persistCheckpoints();
    return true;
  }

  getStorageSummary() {
    const checkpointBytes = this.checkpoints.reduce((sum, c) => sum + c.byteSize, 0);
    const backupBytes = projectManager.getBackups().reduce((sum, b) => sum + b.byteSize, 0);
    const deltaMetaBytes = new TextEncoder().encode(JSON.stringify(this.deltas)).byteLength;
    return {
      checkpointCount: this.checkpoints.length,
      checkpointBytes,
      backupCount: projectManager.getBackups().length,
      backupBytes,
      deltaCount: this.deltas.length,
      deltaMetaBytes,
      totalVaultStorageBytes: checkpointBytes + backupBytes + deltaMetaBytes,
    };
  }

  hasDeltaId(deltaId: string): boolean {
    return this.deltas.some((d) => d.deltaId === deltaId);
  }

  async clearAllForTest(): Promise<void> {
    this.state = { ...DEFAULT_VAULT_STATE };
    this.deltas = [];
    this.checkpoints = [];
    await Promise.all([
      localStore.delete('settings', VAULT_STATE_KEY),
      localStore.delete('settings', VAULT_DELTAS_KEY),
      localStore.delete('settings', VAULT_CHECKPOINTS_KEY),
    ]);
    this.notify();
  }
}

export const vaultManager = new VaultManager();
