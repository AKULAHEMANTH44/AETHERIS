import type {
  BlueprintFileEntry,
  ProjectBlueprint,
  ProjectSpecification,
  ProjectTemplate,
} from './softwareTypes';
import { templateRegistry } from './templateRegistry';

function collectDirectories(paths: string[]): string[] {
  const dirs = new Set<string>();
  for (const rel of paths) {
    const parts = rel.split('/');
    parts.pop();
    let acc = '';
    for (const part of parts) {
      if (!part) continue;
      acc = acc ? `${acc}/${part}` : part;
      dirs.add(acc);
    }
  }
  return Array.from(dirs).sort();
}

/**
 * Deterministic Project Blueprint Builder.
 * Produces a complete reviewable architectural blueprint before any file is written.
 */
export class ProjectBlueprintBuilder {
  build(spec: ProjectSpecification, explicitTemplate?: ProjectTemplate): ProjectBlueprint {
    const template = explicitTemplate ?? templateRegistry.matchForSpecification(spec);
    if (!template) {
      throw new Error(
        `No compatible template found for type="${spec.type}", language="${spec.language}", framework="${spec.framework}".`
      );
    }

    const files: BlueprintFileEntry[] = template.files.map((f) => {
      const rendered = f.render(spec);
      return {
        relativePath: f.relativePath,
        purpose: f.purpose,
        kind: f.kind,
        required: f.required,
        estimatedBytes: new TextEncoder().encode(rendered).byteLength,
      };
    });

    const directories = collectDirectories(files.map((f) => f.relativePath));
    const modules = files.filter((f) => f.kind === 'source').map((f) => f.relativePath);
    const configurationFiles = files
      .filter((f) => f.kind === 'config' || f.kind === 'manifest' || f.kind === 'env')
      .map((f) => f.relativePath);
    const estimatedTotalBytes = files.reduce((sum, f) => sum + f.estimatedBytes, 0);

    const architectureSummary =
      `${template.name} v${template.version} (${spec.language} / ${spec.framework} / ${spec.buildTool}) — ` +
      `${directories.length} director${directories.length === 1 ? 'y' : 'ies'}, ${files.length} files, ` +
      `${template.dependencies.length} declared dependencies. Database: ${spec.database ?? 'none'}.`;

    const buildRequirements = [
      ...template.requiredToolchains.map((t) => `Local toolchain required: ${t}`),
      `Build hint: ${template.buildCommandHint}`,
      `Start hint: ${template.startCommandHint}`,
    ];

    const testPlan = [
      `Static validation via Aetheris ProjectValidationEngine (required files, manifests, imports, syntax).`,
      `Project test command hint: ${template.testCommandHint}`,
      ...files.filter((f) => f.kind === 'test').map((f) => `Generated test file: ${f.relativePath}`),
    ];

    return {
      blueprintId: `bp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
      templateId: template.id,
      templateVersion: template.version,
      specification: { ...spec, templateId: template.id },
      architectureSummary,
      directories,
      files,
      dependencies: [...template.dependencies],
      modules,
      configurationFiles,
      testPlan,
      buildRequirements,
      knownLimitations: [
        ...template.knownLimitations,
        'Static blueprint generation does NOT install packages, compile code, or verify runtime execution.',
      ],
      approved: false,
      estimatedTotalBytes,
    };
  }
}

export const projectBlueprintBuilder = new ProjectBlueprintBuilder();
