import { softwareCreationEngine } from '../software/softwareCreationEngine';
import { templateRegistry } from '../software/templateRegistry';
import type { ProjectSpecification } from '../software/softwareTypes';
import type {
  AppTargetPlatform,
  ApplicationBlueprint,
  ApplicationSpecification,
} from './applicationDevelopmentEngine';
import { applicationTemplateRegistry } from './applicationTemplateRegistry';

export class ApplicationBlueprintBuilder {
  build(spec: ApplicationSpecification, templateOverride?: AppTargetPlatform): {
    ok: boolean;
    blueprint: ApplicationBlueprint | null;
    errors: string[];
  } {
    const targetId = templateOverride ?? spec.primaryTarget;
    const tpl = applicationTemplateRegistry.get(targetId);
    if (!tpl) {
      return { ok: false, blueprint: null, errors: [`Unknown application template "${targetId}".`] };
    }
    const compat = applicationTemplateRegistry.isCompatible(targetId, spec);
    if (!compat.compatible) {
      return { ok: false, blueprint: null, errors: compat.reasons };
    }

    // Also build linked Phase 26 blueprint when a backing Phase 26 template exists
    if (tpl.phase26TemplateId) {
      const p26Tpl = templateRegistry.get(tpl.phase26TemplateId);
      if (p26Tpl) {
        const p26Spec: ProjectSpecification = {
          name: spec.appName,
          description: spec.description,
          type: p26Tpl.projectType,
          category: p26Tpl.category,
          language: p26Tpl.languages[0] ?? 'typescript',
          framework: p26Tpl.framework,
          buildTool: p26Tpl.buildTool,
          features: spec.features,
          database: 'none',
          target: 'local-development',
          templateId: p26Tpl.id,
        };
        softwareCreationEngine.buildBlueprint(p26Spec, p26Tpl.id);
      }
    }

    const dirs = new Set<string>();
    const plannedFiles = tpl.files.map((f) => {
      const slash = f.relativePath.lastIndexOf('/');
      if (slash > 0) dirs.add(f.relativePath.slice(0, slash));
      return { relativePath: f.relativePath, kind: f.kind, required: f.required };
    });

    const blueprint: ApplicationBlueprint = {
      blueprintId: `appbp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
      specification: spec,
      templateId: tpl.id,
      templateVersion: tpl.version,
      scaffoldOnly: tpl.scaffoldOnly,
      directories: Array.from(dirs).sort(),
      plannedFiles,
      requiredToolchains: [...tpl.requiredToolchains],
      toolchainNote: tpl.scaffoldOnly
        ? `${tpl.displayName} generates a scaffold only; native packaging requires external OS/SDK toolchains.`
        : `${tpl.displayName} uses local deterministic runtimes (${tpl.requiredToolchains.join(', ') || 'none'}).`,
      limitations: [...tpl.limitations],
    };

    return { ok: true, blueprint, errors: [] };
  }
}

export const applicationBlueprintBuilder = new ApplicationBlueprintBuilder();
