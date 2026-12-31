import type { DeliverySpecification, DeliveryBlueprint } from './deliveryEngine';
import { applicationBlueprintBuilder } from '../appdevelopment/applicationBlueprintBuilder';

export class DeliveryBlueprintBuilder {
  build(spec: DeliverySpecification): { ok: boolean; blueprint: DeliveryBlueprint | null; errors: string[] } {
    const appSpec = {
      appName: spec.appName,
      description: spec.description,
      targetPlatforms: [spec.targetPlatform],
      primaryTarget: spec.targetPlatform,
      features: spec.features,
      pagesAndScreens: ['HomePage', 'StatusPage'],
      dataModels: [],
      routes: [],
      dependencies: [],
      buildRequirements: [],
      testingRequirements: ['smoke-tests'],
      permissions: ['project.create'],
      requiredAssets: [],
      requestedAt: spec.requestedAt,
    };

    const appBpRes = applicationBlueprintBuilder.build(appSpec, spec.targetPlatform);
    if (!appBpRes.ok || !appBpRes.blueprint) {
      return { ok: false, blueprint: null, errors: appBpRes.errors };
    }

    const appBp = appBpRes.blueprint;
    const blueprint: DeliveryBlueprint = {
      blueprintId: `delbp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      specification: spec,
      targetAdapterId: spec.deploymentAdapterId,
      estimatedFilesCount: appBp.plannedFiles.length,
      estimatedBytes: appBp.plannedFiles.length * 1024,
      securityGateRequired: true,
      plannedSteps: [
        'Validate specification',
        'Generate application workspace',
        'Audit dependencies & secrets',
        'Execute build & unit tests',
        'Security review & IAM verification',
        'Create reproducible package BOM',
        'Acquire single-use deployment approval',
        'Execute deployment adapter',
        'Verify release health & record release',
      ],
      createdAt: Date.now(),
    };

    return { ok: true, blueprint, errors: [] };
  }
}

export const deliveryBlueprintBuilder = new DeliveryBlueprintBuilder();
