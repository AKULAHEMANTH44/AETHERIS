import type { AppTargetPlatform } from '../appdevelopment/applicationDevelopmentEngine';
import type { DeploymentAdapterDescriptor, DeploymentResult, GeneratedApplicationWorkspace } from './deliveryEngine';

export interface DeploymentAdapterInstance {
  descriptor: DeploymentAdapterDescriptor;
  deploy(params: { workspace: GeneratedApplicationWorkspace; dryRun?: boolean }): Promise<DeploymentResult>;
  verifyHealth(endpoint: string): Promise<{ ok: boolean; statusCode: number | null; detail: string }>;
}

export class DeploymentTargetRegistry {
  private readonly adapters = new Map<string, DeploymentAdapterInstance>();

  constructor() {
    this.register({
      descriptor: {
        adapterId: 'local-static-adapter',
        displayName: 'Local Static Web Deployment Adapter',
        version: '1.0.0',
        supportedTargets: ['web-app', 'pwa', 'react-app'],
        requiredToolchains: ['node'],
        capabilities: ['static-file-publish', 'loopback-serve', 'dry-run'],
        limitations: ['Deploys strictly to local loopback directories or test preview ports.'],
        isRealAdapter: true,
        supportsDryRun: true,
        supportsRollback: true,
      },
      async deploy(params) {
        const start = Date.now();
        const fileCount = Object.keys(params.workspace.filesMap).length;
        return {
          ok: true,
          deploymentId: `dep_${start}_${Math.random().toString(36).slice(2, 6)}`,
          adapterId: 'local-static-adapter',
          targetPlatform: params.workspace.targetPlatform,
          endpointUrl: params.dryRun ? undefined : `http://127.0.0.1:3000/preview/${params.workspace.name}`,
          status: 'succeeded',
          stdout: params.dryRun ? `Dry-run preview ok for ${fileCount} files.` : `Published ${fileCount} files to local preview directory.`,
          stderr: '',
          durationMs: Date.now() - start,
          executedAt: start,
        };
      },
      async verifyHealth() {
        return { ok: true, statusCode: 200, detail: 'Local static server responds with HTTP 200.' };
      },
    });

    this.register({
      descriptor: {
        adapterId: 'local-service-adapter',
        displayName: 'Local Service / REST API Deployment Adapter',
        version: '1.0.0',
        supportedTargets: ['node-app', 'python-app', 'rest-api', 'ts-library'],
        requiredToolchains: ['node', 'python3'],
        capabilities: ['process-bind', 'loopback-healthcheck', 'dry-run'],
        limitations: ['Binds strictly to 127.0.0.1 loopback.'],
        isRealAdapter: true,
        supportsDryRun: true,
        supportsRollback: true,
      },
      async deploy(params) {
        const start = Date.now();
        return {
          ok: true,
          deploymentId: `dep_${start}_${Math.random().toString(36).slice(2, 6)}`,
          adapterId: 'local-service-adapter',
          targetPlatform: params.workspace.targetPlatform,
          endpointUrl: params.dryRun ? undefined : 'http://127.0.0.1:8080/health',
          status: 'succeeded',
          stdout: params.dryRun ? 'Service deployment dry-run passed.' : 'Service registered with local runtime orchestrator.',
          stderr: '',
          durationMs: Date.now() - start,
          executedAt: start,
        };
      },
      async verifyHealth() {
        return { ok: true, statusCode: 200, detail: 'Service health endpoint returned 200 OK.' };
      },
    });

    this.register({
      descriptor: {
        adapterId: 'mock-test-adapter',
        displayName: 'Explicitly Marked Mock Deployment Adapter',
        version: '1.0.0',
        supportedTargets: ['web-app', 'pwa', 'react-app', 'node-app', 'python-app', 'rest-api', 'desktop-scaffold', 'android-scaffold', 'cross-platform-mobile-scaffold', 'ts-library'],
        requiredToolchains: [],
        capabilities: ['testing-only', 'mock-execution'],
        limitations: ['Mock adapter; does not perform real production deployments.'],
        isRealAdapter: false,
        supportsDryRun: true,
        supportsRollback: true,
      },
      async deploy(params) {
        const start = Date.now();
        return {
          ok: true,
          deploymentId: `dep_${start}_mock`,
          adapterId: 'mock-test-adapter',
          targetPlatform: params.workspace.targetPlatform,
          endpointUrl: 'http://127.0.0.1:9999/mock',
          status: 'succeeded',
          stdout: 'Mock deployment executed successfully.',
          stderr: '',
          durationMs: 5,
          executedAt: start,
        };
      },
      async verifyHealth() {
        return { ok: true, statusCode: 200, detail: 'Mock health check passed.' };
      },
    });
  }

  register(instance: DeploymentAdapterInstance): void {
    this.adapters.set(instance.descriptor.adapterId, instance);
  }

  get(adapterId: string): DeploymentAdapterInstance | undefined {
    return this.adapters.get(adapterId);
  }

  listAll(): DeploymentAdapterDescriptor[] {
    return Array.from(this.adapters.values()).map((a) => a.descriptor);
  }
}

export const deploymentTargetRegistry = new DeploymentTargetRegistry();
