import type {
  AppLifecycleState,
  ApplicationArtifactRecord,
  ApplicationPackageRecord,
} from './applicationDevelopmentEngine';

const STATE_ORDER: Record<AppLifecycleState, number> = {
  SPECIFICATION_READY: 0,
  PROJECT_GENERATED: 1,
  BUILD_READY: 2,
  BUILD_RUNNING: 3,
  BUILD_SUCCEEDED: 4,
  BUILD_FAILED: 4,
  TEST_RUNNING: 5,
  TEST_PASSED: 6,
  TEST_FAILED: 6,
  PACKAGE_CREATED: 7,
  SIGNING_REQUIRED: 8,
  SIGNED_VERIFIED: 9,
  INSTALLATION_VERIFIED: 10,
  UNSUPPORTED: 0,
};

export class ApplicationArtifactRegistry {
  private readonly artifacts: ApplicationArtifactRecord[] = [];
  private readonly packages: ApplicationPackageRecord[] = [];
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber error
      }
    }
  }

  canTransition(current: AppLifecycleState, next: AppLifecycleState): { allowed: boolean; reason: string } {
    if (next === current) return { allowed: true, reason: 'Idempotent state preserved.' };
    if (next === 'SPECIFICATION_READY' || next === 'PROJECT_GENERATED' || next === 'BUILD_READY' || next === 'UNSUPPORTED') {
      return { allowed: true, reason: `Workspace/target state transition ${current} -> ${next}.` };
    }
    if (next === 'BUILD_RUNNING') {
      if (STATE_ORDER[current] < STATE_ORDER['BUILD_READY'] || current === 'UNSUPPORTED') {
        return { allowed: false, reason: 'Cannot transition to BUILD_RUNNING before BUILD_READY validation.' };
      }
      return { allowed: true, reason: `Started build (${current} -> BUILD_RUNNING).` };
    }
    if (next === 'BUILD_SUCCEEDED' || next === 'BUILD_FAILED') {
      if (STATE_ORDER[current] < STATE_ORDER['BUILD_READY'] || current === 'UNSUPPORTED') {
        return { allowed: false, reason: `Cannot transition to ${next} before BUILD_READY validation.` };
      }
      return { allowed: true, reason: `Build outcome (${current} -> ${next}).` };
    }
    if (next === 'TEST_RUNNING' || next === 'TEST_PASSED' || next === 'TEST_FAILED') {
      const validPreTest =
        current === 'BUILD_SUCCEEDED' ||
        current === 'TEST_RUNNING' ||
        current === 'TEST_PASSED' ||
        current === 'TEST_FAILED';
      if (!validPreTest) {
        return { allowed: false, reason: `Cannot transition to ${next} before BUILD_SUCCEEDED.` };
      }
      return { allowed: true, reason: `Test execution transition (${current} -> ${next}).` };
    }
    if (next === 'PACKAGE_CREATED') {
      const buildWasVerified =
        current === 'BUILD_SUCCEEDED' ||
        current === 'TEST_PASSED';
      if (!buildWasVerified) {
        return { allowed: false, reason: 'Cannot create a verified package before BUILD_SUCCEEDED (or TEST_PASSED).' };
      }
      return { allowed: true, reason: `Package created (${current} -> PACKAGE_CREATED).` };
    }
    if (next === 'SIGNING_REQUIRED' && STATE_ORDER[current] < STATE_ORDER['PACKAGE_CREATED']) {
      return { allowed: false, reason: 'Cannot mark SIGNING_REQUIRED before PACKAGE_CREATED.' };
    }
    if (next === 'SIGNED_VERIFIED' && current !== 'SIGNING_REQUIRED' && current !== 'PACKAGE_CREATED') {
      return { allowed: false, reason: 'Cannot mark SIGNED_VERIFIED before PACKAGE_CREATED / SIGNING_REQUIRED.' };
    }
    if (next === 'INSTALLATION_VERIFIED' && current !== 'SIGNED_VERIFIED') {
      return { allowed: false, reason: 'Cannot mark INSTALLATION_VERIFIED before SIGNED_VERIFIED.' };
    }
    return { allowed: true, reason: `Valid transition ${current} -> ${next}.` };
  }

  registerArtifact(record: Omit<ApplicationArtifactRecord, 'artifactId' | 'createdAt'>): {
    ok: boolean;
    artifact?: ApplicationArtifactRecord;
    error?: string;
  } {
    if (record.signed && record.lifecycleState !== 'SIGNED_VERIFIED' && record.lifecycleState !== 'INSTALLATION_VERIFIED') {
      return {
        ok: false,
        error: 'Security rule: unsigned or unverified artifacts cannot claim signed=true before SIGNED_VERIFIED.',
      };
    }
    if (record.installable && record.lifecycleState !== 'INSTALLATION_VERIFIED') {
      return {
        ok: false,
        error: 'Security rule: packages cannot claim installable=true before INSTALLATION_VERIFIED.',
      };
    }
    const full: ApplicationArtifactRecord = {
      artifactId: `app_art_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
      ...record,
    };
    this.artifacts.unshift(full);
    if (this.artifacts.length > 100) this.artifacts.length = 100;
    this.notify();
    return { ok: true, artifact: full };
  }

  registerPackage(pkg: ApplicationPackageRecord): void {
    this.packages.unshift(pkg);
    if (this.packages.length > 60) this.packages.length = 60;
    this.notify();
  }

  listArtifacts(projectId?: string): ApplicationArtifactRecord[] {
    return projectId ? this.artifacts.filter((a) => a.projectId === projectId) : [...this.artifacts];
  }

  listPackages(projectId?: string): ApplicationPackageRecord[] {
    return projectId ? this.packages.filter((p) => p.projectId === projectId) : [...this.packages];
  }

  getPackage(packageId: string): ApplicationPackageRecord | undefined {
    return this.packages.find((p) => p.packageId === packageId);
  }

  clear(): void {
    this.artifacts.length = 0;
    this.packages.length = 0;
    this.notify();
  }
}

export const applicationArtifactRegistry = new ApplicationArtifactRegistry();
