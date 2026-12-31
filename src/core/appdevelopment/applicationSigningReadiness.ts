import type {
  AppLifecycleState,
  ApplicationPackageRecord,
  SigningReadinessReport,
} from './applicationDevelopmentEngine';
import { applicationArtifactRegistry } from './applicationArtifactRegistry';
import { applicationProjectGenerator } from './applicationProjectGenerator';

export class ApplicationSigningReadinessEngine {
  evaluateSigningReadiness(params: {
    pkg: ApplicationPackageRecord;
    hasCodeSigningCertificate?: boolean;
    hasAndroidKeystore?: boolean;
    cryptographicSignatureVerified?: boolean;
    installVerifiedCheck?: boolean;
  }): SigningReadinessReport {
    const { pkg } = params;
    const missingSigningRequirements: string[] = [];
    const recommendations: string[] = [];
    let signingMethod = 'sha256-integrity-manifest';

    if (pkg.targetPlatform === 'android-scaffold' || pkg.targetPlatform === 'cross-platform-mobile-scaffold') {
      signingMethod = 'apksigner / Android Keystore v2-v3';
      if (!params.hasAndroidKeystore) {
        missingSigningRequirements.push('Release JKS/PKCS12 Android keystore not provisioned.');
      }
      recommendations.push('Run jarsigner/apksigner locally with user-controlled keystore before installing on physical device.');
    } else if (pkg.targetPlatform === 'desktop-scaffold') {
      signingMethod = 'OS Code Signing (Authenticode / Notarization / GPG)';
      if (!params.hasCodeSigningCertificate) {
        missingSigningRequirements.push('Desktop code-signing certificate not configured.');
      }
      recommendations.push('Sign binary with OS-trusted developer certificate prior to distribution.');
    } else {
      signingMethod = 'SHA-256 checksum & Subresource Integrity (SRI)';
      if (!params.hasCodeSigningCertificate) {
        missingSigningRequirements.push('Detached GPG/Sigstore publisher signature not attached.');
      }
      recommendations.push('Verify SHA-256 manifest digest and serve web/PWA assets over HTTPS.');
    }

    // Never claim cryptographic signature without verified signing output
    const signed = missingSigningRequirements.length === 0 && Boolean(params.cryptographicSignatureVerified);
    const installVerified = signed && Boolean(params.installVerifiedCheck);
    const nextState: AppLifecycleState = installVerified
      ? 'INSTALLATION_VERIFIED'
      : signed
        ? 'SIGNED_VERIFIED'
        : 'SIGNING_REQUIRED';

    applicationProjectGenerator.updateLifecycleState(pkg.projectId, nextState);
    applicationArtifactRegistry.registerArtifact({
      projectId: pkg.projectId,
      packageId: pkg.packageId,
      targetPlatform: pkg.targetPlatform,
      kind: 'reproducible_bom',
      lifecycleState: nextState,
      sha256: pkg.manifestSha256,
      byteSize: pkg.totalBytes,
      signed,
      installable: installVerified,
      notes: `Signing readiness evaluated: ${nextState}. Missing: ${missingSigningRequirements.join('; ') || (signed ? 'install verification pending' : 'cryptographic signature output pending')}.`,
    });

    return {
      projectId: pkg.projectId,
      packageId: pkg.packageId,
      targetPlatform: pkg.targetPlatform,
      lifecycleState: nextState,
      signed,
      installVerified,
      signingMethod,
      missingSigningRequirements,
      recommendations,
      checkedAt: Date.now(),
    };
  }
}

export const applicationSigningReadiness = new ApplicationSigningReadinessEngine();
