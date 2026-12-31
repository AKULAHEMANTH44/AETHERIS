/**
 * Aetheris Phase 45 — Application Integration Manager.
 * Reuses Phase 37 communicationProviderRegistry and transparently reports supported vs
 * unsupported integrations (Instagram, LinkedIn, etc. remain honestly marked unsupported).
 */

import { communicationProviderRegistry } from '../communication/communicationProviderRegistry';

export interface WorkspaceIntegrationDescriptor {
  integrationId: string;
  displayName: string;
  kind: 'local_files' | 'desktop_bridge' | 'browser' | 'communication' | 'local_service';
  supported: boolean;
  requiresSeparateApproval: boolean;
  limitationNote: string;
}

export class ApplicationIntegrationManager {
  listIntegrations(): WorkspaceIntegrationDescriptor[] {
    const commAdapters = communicationProviderRegistry.list().map((ad) => ({
      integrationId: `comm:${ad.providerId}`,
      displayName: ad.displayName,
      kind: 'communication' as const,
      supported: ad.state !== 'UNSUPPORTED' && !ad.unsupportedReason,
      requiresSeparateApproval: true,
      limitationNote:
        ad.unsupportedReason ||
        ad.manualHandoffNote ||
        'Requires separate explicit approval before sending.',
    }));

    const existingIds = new Set(commAdapters.map((c) => c.integrationId));
    const extras: WorkspaceIntegrationDescriptor[] = [];
    if (!existingIds.has('comm:instagram_dm')) {
      extras.push({
        integrationId: 'comm:instagram_dm',
        displayName: 'Instagram Direct Messaging',
        kind: 'communication',
        supported: false,
        requiresSeparateApproval: true,
        limitationNote: 'Unsupported: no authorized local API integration available.',
      });
    }
    if (!existingIds.has('comm:linkedin_messaging')) {
      extras.push({
        integrationId: 'comm:linkedin_messaging',
        displayName: 'LinkedIn Messaging',
        kind: 'communication',
        supported: false,
        requiresSeparateApproval: true,
        limitationNote: 'Unsupported: no authorized local API integration available.',
      });
    }

    return [
      {
        integrationId: 'local:authorized_files',
        displayName: 'Authorized Local Files & Documents',
        kind: 'local_files',
        supported: true,
        requiresSeparateApproval: false,
        limitationNote: 'Restricted to authorized workspace roots; moves/deletes require approval.',
      },
      {
        integrationId: 'desktop:bridge',
        displayName: 'Desktop Bridge (Installed Applications)',
        kind: 'desktop_bridge',
        supported: true,
        requiresSeparateApproval: true,
        limitationNote: 'Requires running local Desktop Bridge daemon and allowlisted capability.',
      },
      {
        integrationId: 'browser:local_engine',
        displayName: 'Supported Browser Automation Engine',
        kind: 'browser',
        supported: true,
        requiresSeparateApproval: true,
        limitationNote: 'No bypassing auth, CAPTCHA, MFA, or website policies.',
      },
      ...commAdapters,
      ...extras,
    ];
  }

  validateIntegrationCall(integrationId: string): { ok: boolean; descriptor?: WorkspaceIntegrationDescriptor; error?: string } {
    const found = this.listIntegrations().find((i) => i.integrationId === integrationId);
    if (!found) {
      return { ok: false, error: `Unknown application integration "${integrationId}" (default-deny).` };
    }
    if (!found.supported) {
      return {
        ok: false,
        descriptor: found,
        error: `Integration "${found.displayName}" is honestly marked unsupported: ${found.limitationNote}`,
      };
    }
    return { ok: true, descriptor: found };
  }
}

export const applicationIntegrationManager = new ApplicationIntegrationManager();
