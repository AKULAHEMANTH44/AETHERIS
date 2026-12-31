import { projectSpecificationParser } from '../software/projectSpecificationParser';
import { templateRegistry } from '../software/templateRegistry';
import { softwareCreationEngine } from '../software/softwareCreationEngine';
import { projectValidationEngine } from '../software/projectValidationEngine';
import { buildAutomatedValidationReport } from '../build/buildValidation';
import type { AutomatedValidationReport, DetectedProjectInfo } from '../build/buildTypes';
import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import type { ProjectSpecification } from '../software/softwareTypes';
import {
  MAX_WEBSITE_FILES,
  type AccessibilityAuditResult,
  type AccessibilityCheckItem,
  type ManagedWebsiteProject,
  type WebsiteTemplateMode,
} from './webIntelligenceEngine';
import { websiteProjectManager } from './websiteProjectManager';
import { webSecurityEngine } from './browserSecurityEngine';

/**
 * Deterministic Website Creation, Accessibility & Build Integration Engine (Phase 38).
 * Integrates Phase 26 Software Creation Engine + Phase 27 Build Validation without
 * fabricating build execution results or production deployments.
 */
export class WebsiteCreationEngine {
  auditAccessibilityAndResponsive(filesMap: Record<string, string>): AccessibilityAuditResult {
    const checks: AccessibilityCheckItem[] = [];
    const htmlEntry = filesMap['index.html'] ?? filesMap['public/index.html'] ?? '';
    const cssText = Object.entries(filesMap)
      .filter(([k]) => k.endsWith('.css'))
      .map(([, v]) => v)
      .join('\n');

    const hasHtml = htmlEntry.trim().length > 0;
    const hasLang = /<html[^>]*\blang\s*=\s*["'][a-z]{2}/i.test(htmlEntry);
    const hasTitle = /<title[^>]*>[^<]+<\/title>/i.test(htmlEntry);
    const hasViewport = /<meta[^>]*name=["']viewport["'][^>]*width=device-width/i.test(htmlEntry);
    const hasLandmarkOrRoot = /<(?:main|header|nav|div\s+id=["']root["'])/i.test(htmlEntry);
    const hasResponsiveCss = /@media\s*\(|clamp\(|minmax\(|flex-wrap|grid-template-columns/i.test(cssText);

    checks.push({
      ruleId: 'html_lang',
      severity: 'warning',
      passed: hasHtml && hasLang,
      message: hasLang ? 'Document declares <html lang="...">' : 'Missing <html lang="..."> accessibility attribute.',
    });
    checks.push({
      ruleId: 'document_title',
      severity: 'error',
      passed: hasHtml && hasTitle,
      message: hasTitle ? 'Document includes descriptive <title>.' : 'Missing <title> element.',
    });
    checks.push({
      ruleId: 'responsive_viewport',
      severity: 'error',
      passed: hasHtml && hasViewport,
      message: hasViewport ? 'Responsive viewport meta tag detected.' : 'Missing <meta name="viewport" content="width=device-width...">.',
    });
    checks.push({
      ruleId: 'semantic_structure',
      severity: 'info',
      passed: hasLandmarkOrRoot,
      message: hasLandmarkOrRoot ? 'Main landmark or app mount container present.' : 'Consider adding <main> semantic landmark.',
    });
    checks.push({
      ruleId: 'responsive_css',
      severity: 'info',
      passed: hasResponsiveCss || cssText.length === 0,
      message: hasResponsiveCss ? 'Responsive CSS layout rules detected.' : 'No explicit responsive media/grid rules detected in CSS.',
    });

    const imgMatches = Array.from(htmlEntry.matchAll(/<img\s+([^>]+)>/gi));
    const missingAlt = imgMatches.filter((m) => !/\balt\s*=/i.test(m[1]));
    checks.push({
      ruleId: 'img_alt_text',
      severity: missingAlt.length > 0 ? 'error' : 'info',
      passed: missingAlt.length === 0,
      message:
        missingAlt.length === 0
          ? 'All static <img> elements specify alt attributes.'
          : `${missingAlt.length} <img> element(s) missing alt attribute.`,
    });

    const passedCount = checks.filter((c) => c.passed).length;
    const score = Math.round((passedCount / checks.length) * 100);
    const errorsFailed = checks.some((c) => c.severity === 'error' && !c.passed);

    return {
      passed: !errorsFailed,
      score,
      responsiveMetaPresent: hasViewport,
      responsiveCssPresent: hasResponsiveCss,
      checks,
    };
  }

  async createWebsiteProject(params: {
    callerPrincipalId: string;
    name: string;
    description: string;
    templateId: WebsiteTemplateMode;
    workspaceRoot?: string;
  }): Promise<
    | {
        ok: true;
        project: ManagedWebsiteProject;
        validationSummary: string;
        buildReport: AutomatedValidationReport;
      }
    | { ok: false; error: string }
  > {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Website creation halted by active HULK emergency stop.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'project.create',
      resource: `webproj:${params.name}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const tpl = templateRegistry.get(params.templateId);
    if (!tpl) {
      return { ok: false, error: `Unknown website template "${params.templateId}".` };
    }

    const primaryLanguage = tpl.languages[0] ?? 'typescript';
    const targetKind = tpl.buildTool === 'none' ? 'static-bundle' : 'local-development';
    const sanitizedName = params.name.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'aetheris-site';
    const cleanDescription = params.description.trim() || 'Deterministic website generated by Phase 38';
    const overrides: Partial<ProjectSpecification> = {
      name: sanitizedName,
      description: cleanDescription,
      type: tpl.projectType,
      category: tpl.category,
      language: primaryLanguage,
      framework: tpl.framework,
      buildTool: tpl.buildTool,
      target: targetKind,
    };
    const parsed = projectSpecificationParser.parse(params.description || params.name, overrides);
    const spec: ProjectSpecification = parsed.specification ?? {
      name: sanitizedName,
      description: cleanDescription,
      type: tpl.projectType,
      category: tpl.category,
      language: primaryLanguage,
      framework: tpl.framework,
      buildTool: tpl.buildTool,
      database: 'none',
      target: targetKind,
      features: ['responsive-ui'],
      templateId: params.templateId,
    };

    const blueprint = softwareCreationEngine.buildBlueprint(spec, params.templateId);
    const workspaceRoot = params.workspaceRoot ?? `/workspace/${spec.name}`;
    const dryRunRes = await softwareCreationEngine.generateProject(blueprint, {
      workspaceRoot,
      dryRun: true,
      approved: false,
    });

    if (!dryRunRes.success || Object.keys(dryRunRes.renderedFiles).length === 0) {
      return { ok: false, error: dryRunRes.errors.join(' ') || 'Failed to render website template files.' };
    }
    if (Object.keys(dryRunRes.renderedFiles).length > MAX_WEBSITE_FILES) {
      return { ok: false, error: `Generated file count exceeds limit (${MAX_WEBSITE_FILES}).` };
    }

    const staticVal = projectValidationEngine.validate(
      workspaceRoot,
      params.templateId,
      dryRunRes.renderedFiles
    );
    const accessibility = this.auditAccessibilityAndResponsive(dryRunRes.renderedFiles);

    const fileKeys = Object.keys(dryRunRes.renderedFiles);
    const detectedInfo: DetectedProjectInfo = {
      projectRoot: workspaceRoot,
      projectName: spec.name,
      adapterId: params.templateId.includes('vite') ? 'react-vite' : 'static-web',
      projectType: tpl.framework,
      detectedFrom: fileKeys.slice(0, 6),
      hasPackageJson: 'package.json' in dryRunRes.renderedFiles,
      hasTsConfig: 'tsconfig.json' in dryRunRes.renderedFiles,
      hasViteConfig: 'vite.config.ts' in dryRunRes.renderedFiles || 'vite.config.js' in dryRunRes.renderedFiles,
      hasIndexHtml: 'index.html' in dryRunRes.renderedFiles,
      hasPythonEntry: false,
      hasTests: fileKeys.some((k) => k.includes('test')),
      previewable: 'index.html' in dryRunRes.renderedFiles,
      previewSubdir: tpl.buildTool === 'vite' ? 'dist' : '.',
      entryFile: 'src/main.tsx' in dryRunRes.renderedFiles ? 'src/main.tsx' : 'index.html' in dryRunRes.renderedFiles ? 'index.html' : null,
      scripts: tpl.buildTool === 'vite' ? { build: 'vite build', dev: 'vite' } : {},
      declaredDependencies: tpl.dependencies.filter((d) => d.scope === 'runtime').map((d) => `${d.name}@${d.version}`),
      declaredDevDependencies: tpl.dependencies.filter((d) => d.scope === 'dev').map((d) => `${d.name}@${d.version}`),
      requiredRuntimes: tpl.buildTool === 'vite' ? ['node', 'npm', 'vite'] : [],
      supported: true,
    };

    const buildReport = buildAutomatedValidationReport({
      detected: detectedInfo,
      buildResult: null,
      indexHtmlContent: dryRunRes.renderedFiles['index.html'] ?? null,
      sourceFilesMap: dryRunRes.renderedFiles,
    });

    const project = websiteProjectManager.registerProject({
      name: spec.name,
      ownerPrincipalId: params.callerPrincipalId,
      templateId: params.templateId,
      workspaceRoot,
      filesMap: dryRunRes.renderedFiles,
      accessibility,
      staticValidationPassed: staticVal.staticValidationPassed,
      buildVerified: false, // honest: static checks ran cleanly, external npm build not yet executed
    });

    webSecurityEngine.recordEvent({
      principalId: params.callerPrincipalId,
      agentId: 'steve',
      action: 'website_created',
      target: project.projectId,
      outcome: 'allowed',
      reason: `Created ${params.templateId} website project "${project.name}" (${Object.keys(project.filesMap).length} files).`,
      flags: [],
    });

    return {
      ok: true,
      project,
      validationSummary: staticVal.summary,
      buildReport,
    };
  }
}

export const websiteCreationEngine = new WebsiteCreationEngine();
