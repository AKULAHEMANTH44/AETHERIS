import type { ConfigEnvironmentProfile, DeliveryEnvironmentConfig } from './deliveryEngine';

const SECRET_KEY_PATTERNS = /(API_KEY|SECRET|PASSWORD|TOKEN|AUTH|CREDENTIAL|PRIVATE_KEY)/i;

export class EnvironmentManager {
  private readonly profiles = new Map<ConfigEnvironmentProfile, DeliveryEnvironmentConfig>();

  constructor() {
    this.profiles.set('development', {
      profile: 'development',
      variables: { NODE_ENV: 'development', PORT: '3000', LOG_LEVEL: 'debug' },
      secretsRedacted: { NODE_ENV: 'development', PORT: '3000', LOG_LEVEL: 'debug' },
      isValid: true,
      missingKeys: [],
      insecureKeys: [],
      updatedAt: Date.now(),
    });
    this.profiles.set('testing', {
      profile: 'testing',
      variables: { NODE_ENV: 'test', PORT: '0', LOG_LEVEL: 'warn' },
      secretsRedacted: { NODE_ENV: 'test', PORT: '0', LOG_LEVEL: 'warn' },
      isValid: true,
      missingKeys: [],
      insecureKeys: [],
      updatedAt: Date.now(),
    });
    this.profiles.set('production', {
      profile: 'production',
      variables: { NODE_ENV: 'production', PORT: '8080', LOG_LEVEL: 'info' },
      secretsRedacted: { NODE_ENV: 'production', PORT: '8080', LOG_LEVEL: 'info' },
      isValid: true,
      missingKeys: [],
      insecureKeys: [],
      updatedAt: Date.now(),
    });
  }

  getProfile(profile: ConfigEnvironmentProfile): DeliveryEnvironmentConfig | undefined {
    return this.profiles.get(profile);
  }

  updateProfile(profile: ConfigEnvironmentProfile, vars: Record<string, string>): DeliveryEnvironmentConfig {
    const cleanVars: Record<string, string> = {};
    const secretsRedacted: Record<string, string> = {};
    const insecureKeys: string[] = [];

    for (const [k, v] of Object.entries(vars)) {
      cleanVars[k] = v;
      if (SECRET_KEY_PATTERNS.test(k)) {
        secretsRedacted[k] = '••••••••';
        if (profile === 'production' && v.length < 12) {
          insecureKeys.push(k);
        }
      } else {
        secretsRedacted[k] = v;
      }
    }

    const cfg: DeliveryEnvironmentConfig = {
      profile,
      variables: cleanVars,
      secretsRedacted,
      isValid: insecureKeys.length === 0,
      missingKeys: [],
      insecureKeys,
      updatedAt: Date.now(),
    };
    this.profiles.set(profile, cfg);
    return cfg;
  }
}

export const environmentManager = new EnvironmentManager();
