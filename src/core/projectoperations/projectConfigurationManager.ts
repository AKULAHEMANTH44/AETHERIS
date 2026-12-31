/**
 * Aetheris Phase 44 — Project Configuration Manager.
 * Validates environment and config files, detects secret exposure, redacts values,
 * and builds approval-gated configuration change previews.
 */

import { redactSecrets, type ProjectRecord } from './projectOperationsEngine';

export interface ConfigurationAuditResult {
  projectId: string;
  configFiles: string[];
  redactedEnvPreview: Record<string, string>;
  exposedSecrets: string[];
  inconsistencies: string[];
  valid: boolean;
}

const ENV_SECRET_KEY = /(API_KEY|SECRET|PASSWORD|TOKEN|CREDENTIAL|PRIVATE_KEY)/i;

export class ProjectConfigurationManager {
  audit(project: ProjectRecord): ConfigurationAuditResult {
    const exposedSecrets: string[] = [];
    const inconsistencies: string[] = [];
    const redactedEnvPreview: Record<string, string> = {};

    for (const [filePath, content] of Object.entries(project.filesMap)) {
      if (typeof content !== 'string') continue;
      if (filePath.endsWith('.env') || filePath.endsWith('.env.local')) {
        for (const line of content.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
          const idx = trimmed.indexOf('=');
          const key = trimmed.slice(0, idx).trim();
          const val = trimmed.slice(idx + 1).trim();
          if (ENV_SECRET_KEY.test(key) && val.length > 0 && !val.includes('REPLACE') && !val.includes('EXAMPLE')) {
            exposedSecrets.push(`${filePath}:${key}`);
            redactedEnvPreview[key] = '[REDACTED_SECRET]';
          } else {
            redactedEnvPreview[key] = redactSecrets(val);
          }
        }
      }

      if (filePath.endsWith('package.json')) {
        try {
          const pkg = JSON.parse(content);
          if (!pkg.name || !pkg.version) {
            inconsistencies.push(`${filePath} missing name or version field.`);
          }
        } catch {
          inconsistencies.push(`${filePath} contains invalid JSON.`);
        }
      }
    }

    return {
      projectId: project.projectId,
      configFiles: [...project.configFiles],
      redactedEnvPreview,
      exposedSecrets,
      inconsistencies,
      valid: exposedSecrets.length === 0 && inconsistencies.length === 0,
    };
  }

  previewUpdate(current: Record<string, string>, updates: Record<string, string>): {
    diffKeys: string[];
    redactedPreview: Record<string, string>;
  } {
    const diffKeys = Object.keys(updates).filter((k) => current[k] !== updates[k]);
    const merged: Record<string, string> = { ...current, ...updates };
    const redactedPreview: Record<string, string> = {};
    for (const [k, v] of Object.entries(merged)) {
      redactedPreview[k] = ENV_SECRET_KEY.test(k) ? '[REDACTED_SECRET]' : redactSecrets(v);
    }
    return { diffKeys, redactedPreview };
  }
}

export const projectConfigurationManager = new ProjectConfigurationManager();
