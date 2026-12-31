import { buildRuntimeEngine } from '../build/buildRuntimeEngine';
import type {
  AppTargetPlatform,
  ToolchainProbeEntry,
  ToolchainReport,
} from './applicationDevelopmentEngine';
import { applicationTemplateRegistry } from './applicationTemplateRegistry';

export type BinaryProbeFn = (tool: string) => Promise<ToolchainProbeEntry>;

export function isNodeHost(): boolean {
  return typeof process !== 'undefined' && Boolean(process.versions?.node) && typeof window === 'undefined';
}

async function defaultNodeProbe(tool: string): Promise<ToolchainProbeEntry> {
  if (!isNodeHost()) {
    return {
      tool,
      available: false,
      version: null,
      executablePath: null,
      detail: 'Browser runtime cannot directly execute OS binaries without Desktop Bridge.',
    };
  }
  try {
    const modName = 'node:child_process';
    const cp = (await import(/* @vite-ignore */ modName)) as typeof import('node:child_process');
    const whichPath = cp.execFileSync('which', [tool], { encoding: 'utf8', timeout: 2500 }).trim();
    if (!whichPath) {
      return { tool, available: false, version: null, executablePath: null, detail: `"${tool}" not found on PATH.` };
    }
    let version = 'installed';
    try {
      const verArg = tool === 'java' || tool === 'javac' ? '-version' : '--version';
      const out = cp.execFileSync(whichPath, [verArg], { encoding: 'utf8', timeout: 2500, stdio: ['ignore', 'pipe', 'pipe'] });
      version = (out || '').split(/\r?\n/)[0]?.trim() || 'installed';
    } catch (e: unknown) {
      const stderr = (e as { stderr?: string })?.stderr;
      if (typeof stderr === 'string' && stderr.trim()) {
        version = stderr.split(/\r?\n/)[0].trim();
      }
    }
    return {
      tool,
      available: true,
      version,
      executablePath: whichPath,
      detail: `Detected ${tool} at ${whichPath}.`,
    };
  } catch {
    return { tool, available: false, version: null, executablePath: null, detail: `"${tool}" not installed or not on PATH.` };
  }
}

export class CrossPlatformTargetManager {
  async probeToolchains(
    target: AppTargetPlatform,
    customProbe?: BinaryProbeFn
  ): Promise<ToolchainReport> {
    const tpl = applicationTemplateRegistry.get(target);
    const requiredTools = tpl ? [...tpl.requiredToolchains] : ['node'];
    const probeTools = Array.from(new Set([...requiredTools, 'node', 'npm', 'tsc', 'python3', 'java', 'gradle', 'adb', 'xcodebuild']));

    const hostPlatform =
      typeof process !== 'undefined' && process.platform ? process.platform : typeof navigator !== 'undefined' ? navigator.platform : 'unknown';

    let probes: ToolchainProbeEntry[] = [];
    if (customProbe) {
      probes = await Promise.all(probeTools.map((t) => customProbe(t)));
    } else if (isNodeHost()) {
      probes = await Promise.all(probeTools.map((t) => defaultNodeProbe(t)));
    } else {
      // Browser mode: use Phase 27 Desktop Bridge runtime probe when available
      try {
        const rep = await buildRuntimeEngine.probeRuntimes();
        const byTool = new Map((rep?.runtimes ?? []).map((r) => [r.id as string, r]));
        probes = probeTools.map((tool) => {
          const hit = byTool.get(tool === 'python3' ? 'python' : tool);
          if (hit) {
            return {
              tool,
              available: hit.available,
              version: hit.version,
              executablePath: hit.executable,
              detail: hit.detail ?? (hit.available ? `Desktop Bridge found ${tool}.` : `${tool} missing on Desktop Bridge host.`),
            };
          }
          return { tool, available: false, version: null, executablePath: null, detail: `${tool} unavailable in browser-only context.` };
        });
      } catch {
        probes = probeTools.map((tool) => ({
          tool,
          available: false,
          version: null,
          executablePath: null,
          detail: 'Native probe offline; start Desktop Bridge for local binary detection.',
        }));
      }
    }

    const byName = new Map(probes.map((p) => [p.tool, p]));
    const missingTools = requiredTools.filter((t) => !byName.get(t)?.available);
    const xcodeAvail = Boolean(byName.get('xcodebuild')?.available) && hostPlatform === 'darwin';
    const androidEnv =
      typeof process !== 'undefined' && process.env
        ? Boolean(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT)
        : false;
    const androidSdkDetected = androidEnv || (Boolean(byName.get('adb')?.available) && Boolean(byName.get('gradle')?.available));

    const limitations: string[] = [];
    if (missingTools.length > 0) {
      limitations.push(`Missing required toolchains for ${target}: ${missingTools.join(', ')}.`);
    }
    if (!xcodeAvail) {
      limitations.push('iOS native compilation unavailable (requires Apple macOS host with Xcode toolchain).');
    }
    if ((target === 'android-scaffold' || target === 'cross-platform-mobile-scaffold') && !androidSdkDetected) {
      limitations.push('Android SDK / Gradle toolchain not detected; scaffold generation works, APK compilation blocked until SDK is installed.');
    }

    return {
      checkedAt: Date.now(),
      hostPlatform,
      target,
      readyToBuild: missingTools.length === 0,
      requiredTools,
      missingTools,
      probes,
      iosAvailable: xcodeAvail,
      androidSdkDetected,
      limitations,
    };
  }
}

export const crossPlatformTargetManager = new CrossPlatformTargetManager();
