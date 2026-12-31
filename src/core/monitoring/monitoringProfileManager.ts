/**
 * Aetheris Phase 46 — Monitoring Profile Manager.
 * Enforces bounded intervals, file size limits, event rates, timeouts, retention,
 * and tamper-detection profile hashes.
 */

import {
  canonicalJson,
  deterministicDigest,
  type MonitoringProfile,
} from './monitoringEngine';

export class MonitoringProfileManager {
  private profiles = new Map<string, MonitoringProfile>();

  constructor() {
    this.registerDefaults();
  }

  private computeHash(p: Omit<MonitoringProfile, 'profileHash' | 'updatedAt'>): string {
    return deterministicDigest(canonicalJson(p));
  }

  registerDefaults(): void {
    this.upsertProfile({
      profileId: 'prof_standard',
      name: 'Standard Local Polling',
      pollIntervalMs: 30_000,
      maxFileSizeBytes: 512 * 1024,
      maxEventsPerMinute: 60,
      probeTimeoutMs: 3_000,
      retentionMaxEvents: 250,
    });
    this.upsertProfile({
      profileId: 'prof_conservative',
      name: 'Conservative Low-Overhead',
      pollIntervalMs: 120_000,
      maxFileSizeBytes: 256 * 1024,
      maxEventsPerMinute: 20,
      probeTimeoutMs: 5_000,
      retentionMaxEvents: 150,
    });
  }

  upsertProfile(params: {
    profileId: string;
    name: string;
    pollIntervalMs: number;
    maxFileSizeBytes: number;
    maxEventsPerMinute: number;
    probeTimeoutMs: number;
    retentionMaxEvents: number;
  }): { ok: boolean; profile?: MonitoringProfile; error?: string } {
    if (params.pollIntervalMs < 1_000) {
      return { ok: false, error: 'Excessive polling rejected: pollIntervalMs must be >= 1000ms.' };
    }
    if (params.maxEventsPerMinute < 1 || params.maxEventsPerMinute > 300) {
      return { ok: false, error: 'maxEventsPerMinute must be bounded between 1 and 300.' };
    }
    if (params.probeTimeoutMs < 50 || params.probeTimeoutMs > 15_000) {
      return { ok: false, error: 'probeTimeoutMs must be bounded between 50ms and 15000ms.' };
    }

    const base = {
      profileId: params.profileId,
      name: params.name,
      pollIntervalMs: params.pollIntervalMs,
      maxFileSizeBytes: Math.max(1024, Math.min(params.maxFileSizeBytes, 5 * 1024 * 1024)),
      maxEventsPerMinute: params.maxEventsPerMinute,
      probeTimeoutMs: params.probeTimeoutMs,
      retentionMaxEvents: Math.max(10, Math.min(params.retentionMaxEvents, 1000)),
    };

    const profile: MonitoringProfile = {
      ...base,
      profileHash: this.computeHash(base),
      updatedAt: Date.now(),
    };
    this.profiles.set(profile.profileId, profile);
    return { ok: true, profile: { ...profile } };
  }

  verifyProfileIntegrity(profile: MonitoringProfile): boolean {
    const base = {
      profileId: profile.profileId,
      name: profile.name,
      pollIntervalMs: profile.pollIntervalMs,
      maxFileSizeBytes: profile.maxFileSizeBytes,
      maxEventsPerMinute: profile.maxEventsPerMinute,
      probeTimeoutMs: profile.probeTimeoutMs,
      retentionMaxEvents: profile.retentionMaxEvents,
    };
    return this.computeHash(base) === profile.profileHash;
  }

  get(profileId: string): MonitoringProfile | undefined {
    const p = this.profiles.get(profileId);
    return p ? { ...p } : undefined;
  }

  list(): MonitoringProfile[] {
    return Array.from(this.profiles.values()).map((p) => ({ ...p }));
  }

  clear(): void {
    this.profiles.clear();
    this.registerDefaults();
  }
}

export const monitoringProfileManager = new MonitoringProfileManager();
