import type {
  EnvValidationReport,
  EnvVarDefinition,
  ServiceEnvProfile,
} from './runtimeTypes.js';
import { runtimeLogger } from './runtimeLogger.js';

const ENV_KEY_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;
const SECRET_NAME_HINT = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|API_KEY|CREDENTIAL|AUTH)/i;

/**
 * Environment Configuration Manager — manages project-specific env profiles
 * with variable-name validation, missing-variable detection, secret masking,
 * preview-first updates, and zero secret exposure to the HUD or logs.
 */
export class EnvironmentManager {
  private profiles = new Map<string, ServiceEnvProfile>();

  upsertProfile(params: {
    serviceId: string;
    name: string;
    variables: EnvVarDefinition[];
    approved: boolean;
  }): { ok: true; profile: ServiceEnvProfile } | { ok: false; error: string } {
    if (!params.approved) {
      return { ok: false, error: 'Explicit user approval is required before updating persistent environment configuration.' };
    }
    const sanitizedVars = params.variables.map((v) => ({
      key: String(v.key ?? '').trim(),
      value: String(v.value ?? ''),
      isSecret: Boolean(v.isSecret || SECRET_NAME_HINT.test(String(v.key ?? ''))),
      required: Boolean(v.required),
      description: v.description,
    }));

    for (const v of sanitizedVars) {
      if (!ENV_KEY_RE.test(v.key)) {
        return { ok: false, error: `Invalid environment variable name "${v.key}".` };
      }
      if (v.isSecret && v.value) {
        runtimeLogger.registerSecretValue(v.value);
      }
    }

    const profileId = `env_${params.serviceId}_${params.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}`;
    const profile: ServiceEnvProfile = {
      profileId,
      serviceId: params.serviceId,
      name: params.name,
      variables: sanitizedVars,
      updatedAt: Date.now(),
    };
    this.profiles.set(profileId, profile);
    return { ok: true, profile: this.maskProfile(profile) };
  }

  /** Returns a safe HUD-renderable copy where secret values are ALWAYS masked. */
  maskProfile(profile: ServiceEnvProfile): ServiceEnvProfile {
    return {
      ...profile,
      variables: profile.variables.map((v) => ({
        ...v,
        value: v.isSecret && v.value ? '••••••••' : v.value,
      })),
    };
  }

  getMaskedProfilesForService(serviceId: string): ServiceEnvProfile[] {
    return Array.from(this.profiles.values())
      .filter((p) => p.serviceId === serviceId)
      .map((p) => this.maskProfile(p));
  }

  validate(profileId: string, requiredKeys: string[] = []): EnvValidationReport {
    const profile = this.profiles.get(profileId);
    if (!profile) {
      return {
        profileId,
        valid: false,
        invalidKeys: [],
        missingRequiredKeys: [...requiredKeys],
        secretKeysMasked: [],
        warnings: ['Environment profile not found.'],
      };
    }

    const invalidKeys: string[] = [];
    const missingRequiredKeys: string[] = [];
    const secretKeysMasked: string[] = [];
    const warnings: string[] = [];
    const presentMap = new Map<string, EnvVarDefinition>();

    for (const v of profile.variables) {
      if (!ENV_KEY_RE.test(v.key)) invalidKeys.push(v.key);
      if (v.isSecret) secretKeysMasked.push(v.key);
      presentMap.set(v.key, v);
      if (v.required && !v.value) missingRequiredKeys.push(v.key);
    }

    for (const reqKey of requiredKeys) {
      const def = presentMap.get(reqKey);
      if (!def || !def.value) {
        if (!missingRequiredKeys.includes(reqKey)) missingRequiredKeys.push(reqKey);
      }
    }

    if (secretKeysMasked.length > 0) {
      warnings.push(`${secretKeysMasked.length} secret variable(s) masked and excluded from HUD/logs.`);
    }

    return {
      profileId,
      valid: invalidKeys.length === 0 && missingRequiredKeys.length === 0,
      invalidKeys,
      missingRequiredKeys,
      secretKeysMasked,
      warnings,
    };
  }

  /** Builds a minimal overlay dictionary strictly for approved subprocess startup. */
  buildRuntimeOverlay(serviceId: string, profileName = 'default'): Record<string, string> {
    const match = Array.from(this.profiles.values()).find(
      (p) => p.serviceId === serviceId && p.name === profileName
    );
    if (!match) return {};
    const out: Record<string, string> = {};
    for (const v of match.variables) {
      if (ENV_KEY_RE.test(v.key) && v.value) out[v.key] = v.value;
    }
    return out;
  }

  clear(): void {
    this.profiles.clear();
  }
}

export const environmentManager = new EnvironmentManager();
