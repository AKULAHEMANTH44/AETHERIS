import { applicationSpecificationParser } from '../appdevelopment/applicationSpecificationParser';
import type { DeliverySpecification, ConfigEnvironmentProfile } from './deliveryEngine';
import type { AppTargetPlatform } from '../appdevelopment/applicationDevelopmentEngine';

export class DeliverySpecificationParser {
  parse(
    promptOrDescription: string,
    overrides: Partial<DeliverySpecification> = {}
  ): { ok: boolean; specification: DeliverySpecification | null; errors: string[]; warnings: string[] } {
    const baseRes = applicationSpecificationParser.parseAndValidate(promptOrDescription, {
      appName: overrides.appName,
      description: overrides.description,
      primaryTarget: overrides.targetPlatform,
    });

    if (!baseRes.ok || !baseRes.specification) {
      return {
        ok: false,
        specification: null,
        errors: [...baseRes.missingRequirements, ...baseRes.contradictions],
        warnings: baseRes.warnings,
      };
    }

    const spec = baseRes.specification;
    const environmentProfile: ConfigEnvironmentProfile = overrides.environmentProfile ?? 'development';
    const deploymentAdapterId = overrides.deploymentAdapterId ?? (spec.primaryTarget === 'pwa' || spec.primaryTarget === 'web-app' ? 'local-static-adapter' : 'local-service-adapter');

    const deliverySpec: DeliverySpecification = {
      deliveryId: `delspec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      appName: spec.appName,
      version: overrides.version ?? '0.1.0',
      description: spec.description,
      targetPlatform: spec.primaryTarget,
      environmentProfile,
      deploymentAdapterId,
      features: spec.features,
      requiredApprovals: ['build.execute', 'test.execute', 'deployment.execute'],
      requestedAt: Date.now(),
    };

    return { ok: true, specification: deliverySpec, errors: [], warnings: baseRes.warnings };
  }
}

export const deliverySpecificationParser = new DeliverySpecificationParser();
