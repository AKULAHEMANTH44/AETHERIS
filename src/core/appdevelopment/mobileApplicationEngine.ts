import type { AppTargetPlatform, ToolchainReport } from './applicationDevelopmentEngine';
import { crossPlatformTargetManager, type BinaryProbeFn } from './crossPlatformTargetManager';

export interface MobileBuildReadinessReport {
  target: AppTargetPlatform;
  scaffoldSupported: boolean;
  nativeAndroidCompileReady: boolean;
  nativeIosCompileReady: boolean;
  missingAndroidTools: string[];
  missingIosRequirements: string[];
  autoSdkDownloadAllowed: false;
  toolchainReport: ToolchainReport;
  guidance: string[];
}

export class MobileApplicationEngine {
  async inspectMobileReadiness(
    target: 'android-scaffold' | 'cross-platform-mobile-scaffold',
    customProbe?: BinaryProbeFn
  ): Promise<MobileBuildReadinessReport> {
    const report = await crossPlatformTargetManager.probeToolchains(target, customProbe);
    const probeMap = new Map(report.probes.map((p) => [p.tool, p.available]));

    const androidTools = ['java', 'javac', 'gradle', 'adb'];
    const missingAndroidTools = androidTools.filter((t) => !probeMap.get(t));
    if (!report.androidSdkDetected) {
      missingAndroidTools.push('ANDROID_HOME/ANDROID_SDK_ROOT');
    }

    const missingIosRequirements: string[] = [];
    if (report.hostPlatform !== 'darwin') {
      missingIosRequirements.push(`macOS host required (detected "${report.hostPlatform}")`);
    }
    if (!probeMap.get('xcodebuild')) {
      missingIosRequirements.push('xcodebuild (Apple Xcode Command Line Tools)');
    }

    const guidance: string[] = [];
    if (missingAndroidTools.length > 0) {
      guidance.push(
        `Android native compilation unavailable until missing items are installed by the user: ${missingAndroidTools.join(', ')}. Automatic SDK downloads are disabled.`
      );
    }
    if (missingIosRequirements.length > 0) {
      guidance.push(`iOS builds unavailable: ${missingIosRequirements.join('; ')}.`);
    }

    return {
      target,
      scaffoldSupported: true,
      nativeAndroidCompileReady: missingAndroidTools.length === 0,
      nativeIosCompileReady: report.iosAvailable,
      missingAndroidTools,
      missingIosRequirements,
      autoSdkDownloadAllowed: false,
      toolchainReport: report,
      guidance,
    };
  }
}

export const mobileApplicationEngine = new MobileApplicationEngine();
