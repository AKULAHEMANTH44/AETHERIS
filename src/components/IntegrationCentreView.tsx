/**
 * Aetheris Phase 48 — Integration Centre HUD View.
 * Deterministic, local-first connector directory displaying actual honest states
 * (never fabricates CONNECTED statuses), OAuth PKCE flow preview, scope viewer,
 * request preview & approval gate, sync manager, webhooks, audit log, offline toggle,
 * credential vault disclosure, and HULK emergency stop.
 */

import { useState } from 'react';
import {
  Activity,
  History,
  KeyRound,
  Link2,
  Plug,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  Webhook,
  WifiOff,
} from 'lucide-react';
import { integrationOrchestrator } from '../core/integrations/integrationOrchestrator';
import { integrationEngine, type ProviderImplementationState } from '../core/integrations/integrationEngine';
import { integrationRegistry } from '../core/integrations/integrationRegistry';
import { integrationCapabilityRegistry } from '../core/integrations/integrationCapabilityRegistry';
import { integrationWebhookManager } from '../core/integrations/integrationWebhookManager';
import { integrationEventProcessor } from '../core/integrations/integrationEventProcessor';
import { integrationDataMapper } from '../core/integrations/integrationDataMapper';
import { integrationAuditManager } from '../core/integrations/integrationAuditManager';
import { integrationRevocationManager } from '../core/integrations/integrationRevocationManager';
import { oauthAuthorizationManager } from '../core/integrations/oauthAuthorizationManager';
import type { IntegrationExecutionPreview } from '../core/integrations/integrationSpecification';

type IntegrationTab =
  | 'providers'
  | 'capabilities'
  | 'oauth'
  | 'sync'
  | 'webhooks'
  | 'audit'
  | 'security'
  | 'agents';

const STATE_BADGE: Record<ProviderImplementationState, string> = {
  CONNECTED: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  AVAILABLE: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  CONFIGURATION_REQUIRED: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  AUTH_REQUIRED: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
  PARTIALLY_SUPPORTED: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200',
  RATE_LIMITED: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  ERROR: 'border-rose-500/50 bg-rose-500/20 text-rose-300',
  DISCONNECTED: 'border-slate-600/50 bg-slate-700/20 text-slate-300',
  UNSUPPORTED: 'border-slate-700 bg-slate-800/40 text-slate-400',
};

export function IntegrationCentreView() {
  const [activeTab, setActiveTab] = useState<IntegrationTab>('providers');
  const [statusBanner, setStatusBanner] = useState('');
  const [tick, setTick] = useState(0);

  // Preview builder state
  const [previewProviderId, setPreviewProviderId] = useState('github');
  const [previewEndpointId, setPreviewEndpointId] = useState('github_create_issue');
  const [previewResult, setPreviewResult] = useState<IntegrationExecutionPreview | null>(null);

  // OAuth PKCE preview state
  const [oauthProviderId, setOauthProviderId] = useState('google_drive');
  const [oauthRedirectUri, setOauthRedirectUri] = useState('http://127.0.0.1:43127/oauth/callback');
  const [oauthChallengeInfo, setOauthChallengeInfo] = useState<string | null>(null);

  const refresh = () => setTick((t) => t + 1);
  void tick;

  const summary = integrationOrchestrator.getSummary();
  const providers = integrationRegistry.list();
  const capabilities = integrationCapabilityRegistry.discoverAll();
  const webhooks = integrationWebhookManager.list();
  const processedEvents = integrationEventProcessor.listProcessed(30);
  const deadLetters = integrationEventProcessor.listDeadLetters(20);
  const syncedRecords = integrationDataMapper.listRecords();
  const auditEntries = integrationAuditManager.list(60);
  const agents = integrationOrchestrator.getAgentAssignments();

  const handleToggleOffline = () => {
    const next = !summary.offlineMode;
    integrationEngine.setOfflineMode(next);
    setStatusBanner(
      next
        ? 'Offline mode enabled: all external HTTP requests blocked while local Aetheris stays fully functional.'
        : 'Offline mode cleared: explicitly configured connectors may execute with approval.'
    );
    refresh();
  };

  const handleToggleEmergencyStop = () => {
    if (summary.health.emergencyStopped) {
      integrationRevocationManager.clearEmergencyStop();
      setStatusBanner('HULK emergency stop cleared. Providers remain disconnected until explicitly authorized.');
    } else {
      const res = integrationRevocationManager.emergencyStopAndRevokeAll();
      setStatusBanner(
        `HULK EMERGENCY STOP: purged ${res.credentialsPurged} volatile credential(s) and revoked ${res.webhooksRevoked} webhook(s).`
      );
    }
    refresh();
  };

  const handleBuildPreview = () => {
    const res = integrationOrchestrator.buildExecutionPreview({
      providerId: previewProviderId,
      accountId: 'user:local_owner',
      endpointId: previewEndpointId,
      payload: { title: 'Preview check', body: 'Dry-run preview only — not sent.' },
      pathParams: { owner: 'owner', repo: 'repo', id: 'doc_id' },
    });
    if (!res.ok || !res.preview) {
      setPreviewResult(null);
      setStatusBanner(`Preview rejected: ${res.error}`);
    } else {
      setPreviewResult(res.preview);
      setStatusBanner(`Preview generated with payloadHash ${res.preview.payloadHash.slice(0, 12)}... (requires explicit approval).`);
    }
    refresh();
  };

  const handleStartOAuthPreview = async () => {
    const provider = integrationRegistry.get(oauthProviderId);
    if (!provider) return;
    const res = await oauthAuthorizationManager.startAuthorizationFlow({
      providerId: oauthProviderId,
      redirectUri: oauthRedirectUri.trim(),
      requestedScopes: provider.requestedOAuthScopes,
    });
    if (!res.ok || !res.flow) {
      setOauthChallengeInfo(null);
      setStatusBanner(`OAuth PKCE setup failed: ${res.error}`);
    } else {
      setOauthChallengeInfo(
        `flowId=${res.flow.flowId} | method=S256 | challenge=${res.flow.codeChallenge.slice(0, 18)}... | scopes=[${res.flow.requestedScopes.join(', ')}] (verifier held strictly in memory)`
      );
      setStatusBanner('PKCE S256 challenge prepared locally (no silent login or live redirect initiated).');
    }
    refresh();
  };

  const tabs: Array<{ id: IntegrationTab; label: string; icon: typeof Plug }> = [
    { id: 'providers', label: 'Providers', icon: Plug },
    { id: 'capabilities', label: 'Capabilities & Preview', icon: Link2 },
    { id: 'oauth', label: 'OAuth PKCE Setup', icon: KeyRound },
    { id: 'sync', label: 'Sync Records', icon: RefreshCw },
    { id: 'webhooks', label: 'Webhooks & Events', icon: Webhook },
    { id: 'audit', label: 'Audit Log', icon: History },
    { id: 'security', label: 'Credential Security', icon: ShieldCheck },
    { id: 'agents', label: '21 Agents', icon: Users },
  ];

  return (
    <div className="min-h-full bg-[#04060a] text-slate-100 p-4 md:p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border border-cyan-500/20 bg-[#080c12] p-4 rounded-lg">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Plug className="w-5 h-5 text-cyan-400" />
            <h1 className="text-lg font-semibold tracking-wider text-cyan-300">
              INTEGRATION CENTRE
            </h1>
            <span className="text-[10px] font-mono-tabular px-2 py-0.5 border border-cyan-500/30 bg-cyan-500/10 text-cyan-300 rounded">
              PHASE 48
            </span>
            <span
              className={`text-[10px] font-mono-tabular px-2 py-0.5 border rounded ${
                summary.offlineMode
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {summary.offlineMode ? 'OFFLINE MODE' : 'LOCAL-FIRST READY'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Optional, explicitly authorized REST &amp; OAuth 2.0 PKCE connectors. Zero LLMs, zero external AI APIs, zero mandatory cloud services.
            Adapters never display CONNECTED until a live account authorization and real API call succeed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleToggleOffline}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs border rounded ${
              summary.offlineMode
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            }`}
          >
            <WifiOff className="w-3.5 h-3.5" />
            {summary.offlineMode ? 'Exit Offline Mode' : 'Enable Offline Mode'}
          </button>
          <button
            onClick={handleToggleEmergencyStop}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded ${
              summary.health.emergencyStopped
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                : 'border-rose-500/60 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            {summary.health.emergencyStopped ? 'Clear HULK Stop' : 'HULK Stop'}
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 rounded text-xs text-cyan-200 font-mono-tabular">
          {statusBanner}
        </div>
      )}

      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: 'Total Providers', value: summary.health.totalProviders, tone: 'text-cyan-300' },
          { label: 'Live Connected', value: summary.health.connectedLiveCount, tone: 'text-emerald-300' },
          { label: 'Config Required', value: summary.health.configurationRequiredCount, tone: 'text-amber-300' },
          { label: 'Synced Records', value: summary.syncedRecordsCount, tone: 'text-slate-100' },
          { label: 'Audit Chain', value: summary.auditChainValid ? 'VALID' : 'BROKEN', tone: summary.auditChainValid ? 'text-emerald-300' : 'text-rose-300' },
        ].map((s) => (
          <div key={s.label} className="border border-slate-800 bg-[#080c12] p-3 rounded">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">{s.label}</div>
            <div className={`text-xl font-mono-tabular font-semibold mt-1 ${s.tone}`}>{s.value}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded border transition ${
                active
                  ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-[#080c12] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* PROVIDERS */}
      {activeTab === 'providers' && (
        <div className="border border-slate-800 bg-[#080c12] rounded overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-900/80 text-slate-400">
              <tr>
                <th className="text-left px-3 py-2">Provider</th>
                <th className="text-left px-3 py-2">Category</th>
                <th className="text-left px-3 py-2">Auth</th>
                <th className="text-left px-3 py-2">State</th>
                <th className="text-left px-3 py-2">Live Verified</th>
                <th className="text-right px-3 py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {providers.map((p) => (
                <tr key={p.providerId}>
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-100">{p.displayName}</div>
                    <div className="text-[11px] font-mono-tabular text-slate-500">{p.apiBaseUrl}</div>
                  </td>
                  <td className="px-3 py-2 font-mono-tabular text-slate-400">{p.category}</td>
                  <td className="px-3 py-2 font-mono-tabular text-slate-300">{p.authMethods.join(', ')}</td>
                  <td className="px-3 py-2">
                    <span className={`px-1.5 py-0.5 border rounded text-[10px] font-mono-tabular ${STATE_BADGE[p.implementationState]}`}>
                      {p.implementationState}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono-tabular">
                    {p.liveVerified ? (
                      <span className="text-emerald-300">YES</span>
                    ) : (
                      <span className="text-amber-300">NO</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      onClick={() => {
                        integrationRevocationManager.disconnectProvider(p.providerId, 'user:local_owner');
                        setStatusBanner(`Disconnected ${p.displayName} and purged any local volatile session/webhooks.`);
                        refresh();
                      }}
                      className="px-2 py-0.5 border border-slate-700 rounded text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      Disconnect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* CAPABILITIES & PREVIEW */}
      {activeTab === 'capabilities' && (
        <div className="space-y-4 text-xs">
          <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-3">
            <h2 className="font-semibold uppercase tracking-wider text-cyan-300">Request Preview &amp; Approval Gate</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <select
                value={previewProviderId}
                onChange={(e) => {
                  const id = e.target.value;
                  setPreviewProviderId(id);
                  const firstEp = integrationRegistry.get(id)?.endpoints[0]?.endpointId ?? '';
                  setPreviewEndpointId(firstEp);
                }}
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
              >
                {providers.map((p) => (
                  <option key={p.providerId} value={p.providerId}>{p.displayName}</option>
                ))}
              </select>
              <select
                value={previewEndpointId}
                onChange={(e) => setPreviewEndpointId(e.target.value)}
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 font-mono-tabular text-slate-200"
              >
                {(integrationRegistry.get(previewProviderId)?.endpoints ?? []).map((e) => (
                  <option key={e.endpointId} value={e.endpointId}>
                    {e.method} {e.endpointId}
                  </option>
                ))}
              </select>
              <button
                onClick={handleBuildPreview}
                className="px-3 py-1.5 border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 rounded"
              >
                Build Execution Preview
              </button>
            </div>
            {previewResult && (
              <div className="border border-cyan-500/30 bg-[#04060a] p-3 rounded font-mono-tabular space-y-1 text-[11px]">
                <div className="text-cyan-300">{previewResult.method} {previewResult.targetUrl}</div>
                <div className="text-slate-300">Operation: {previewResult.operation} | Consequential: {String(previewResult.consequential)}</div>
                <div className="text-slate-400">Required Scopes: [{previewResult.requiredScopes.join(', ')}]</div>
                <div className="text-amber-300">payloadHash: {previewResult.payloadHash}</div>
              </div>
            )}
          </div>

          <div className="border border-slate-800 bg-[#080c12] rounded overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-900/80 text-slate-400">
                <tr>
                  <th className="text-left px-3 py-2">Provider</th>
                  <th className="text-left px-3 py-2">Method</th>
                  <th className="text-left px-3 py-2">Path</th>
                  <th className="text-left px-3 py-2">Permission</th>
                  <th className="text-left px-3 py-2">Scopes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-mono-tabular">
                {capabilities.map((c) => (
                  <tr key={`${c.providerId}:${c.endpoint.endpointId}`}>
                    <td className="px-3 py-2 text-cyan-300">{c.providerId}</td>
                    <td className="px-3 py-2 text-emerald-300">{c.endpoint.method}</td>
                    <td className="px-3 py-2 text-slate-300">{c.endpoint.path}</td>
                    <td className="px-3 py-2 text-amber-200">{c.endpoint.requiredPermission}</td>
                    <td className="px-3 py-2 text-slate-400">{c.endpoint.requiredScopes.join(', ') || 'none'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* OAUTH PKCE SETUP */}
      {activeTab === 'oauth' && (
        <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-3 text-xs">
          <h2 className="font-semibold uppercase tracking-wider text-cyan-300">OAuth 2.0 PKCE (S256) Preparation</h2>
          <p className="text-slate-400">
            Prepares a cryptographic state, nonce, and PKCE S256 code challenge in memory only. No silent login or automatic account connection ever occurs.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <select
              value={oauthProviderId}
              onChange={(e) => setOauthProviderId(e.target.value)}
              className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
            >
              {providers.filter((p) => p.authMethods.includes('oauth2_pkce')).map((p) => (
                <option key={p.providerId} value={p.providerId}>{p.displayName}</option>
              ))}
            </select>
            <input
              value={oauthRedirectUri}
              onChange={(e) => setOauthRedirectUri(e.target.value)}
              className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 font-mono-tabular text-slate-200"
            />
            <button
              onClick={() => void handleStartOAuthPreview()}
              className="px-3 py-1.5 border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 rounded"
            >
              Prepare PKCE Flow
            </button>
          </div>
          {oauthChallengeInfo && (
            <div className="border border-emerald-500/30 bg-emerald-500/10 p-3 rounded font-mono-tabular text-emerald-200">
              {oauthChallengeInfo}
            </div>
          )}
        </div>
      )}

      {/* SYNC */}
      {activeTab === 'sync' && (
        <div className="border border-slate-800 bg-[#080c12] p-4 rounded text-xs space-y-2">
          <div className="text-cyan-300 font-semibold uppercase tracking-wider">Synchronized External Records ({syncedRecords.length})</div>
          {syncedRecords.length === 0 ? (
            <div className="text-slate-500">
              No records synced yet. Read-only preview is default; local records are never silently overwritten.
            </div>
          ) : (
            syncedRecords.map((r) => (
              <div key={r.recordKey} className="border border-slate-800 bg-[#04060a] p-2.5 rounded font-mono-tabular">
                [{r.syncStatus}] {r.providerId} / {r.title} (checksum={r.checksum.slice(0, 10)})
              </div>
            ))
          )}
        </div>
      )}

      {/* WEBHOOKS */}
      {activeTab === 'webhooks' && (
        <div className="space-y-3 text-xs">
          <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-1">
            <div className="text-cyan-300 font-semibold uppercase tracking-wider">
              Webhook Subscriptions ({webhooks.length}) | Processed ({processedEvents.length}) | Dead-Letter ({deadLetters.length})
            </div>
            <div className="text-slate-400">
              Unauthenticated public webhook receivers are disabled. Subscriptions require explicit approval and HMAC-SHA256 verification.
            </div>
          </div>
        </div>
      )}

      {/* AUDIT */}
      {activeTab === 'audit' && (
        <div className="space-y-2 text-xs">
          <div className="text-slate-400 font-mono-tabular">
            Audit Chain Integrity: {summary.auditChainValid ? 'VALID' : 'BROKEN'} ({summary.auditEntriesCount} entries, secrets redacted)
          </div>
          {auditEntries.length === 0 ? (
            <div className="border border-slate-800 bg-[#080c12] p-4 rounded text-slate-500">No integration audit entries yet.</div>
          ) : (
            auditEntries.map((a) => (
              <div key={a.auditId} className="border border-slate-800 bg-[#080c12] p-2.5 rounded font-mono-tabular">
                <span className={a.outcome === 'allowed' ? 'text-emerald-300' : a.outcome === 'halted' ? 'text-rose-300' : 'text-amber-300'}>
                  [{a.outcome.toUpperCase()}]
                </span>{' '}
                <span className="text-cyan-300">{a.providerId}:{a.action}</span> — {a.detail}
              </div>
            ))
          )}
        </div>
      )}

      {/* SECURITY */}
      {activeTab === 'security' && (
        <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-2 text-xs">
          <div className="text-cyan-300 font-semibold uppercase tracking-wider flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5" /> Credential Vault &amp; Storage Disclosure
          </div>
          <div className="font-mono-tabular text-slate-300 space-y-1">
            <div>OS Keychain Available: {String(summary.storage.osKeychainAvailable)}</div>
            <div>Backend: {summary.storage.vaultBackend}</div>
            <div>Phase 22 Local Vault Reused: {String(summary.storage.phase22VaultReused)}</div>
            <div>Phase 23 Key Rotation Reused: {String(summary.storage.phase23KeyRotationReused)}</div>
          </div>
          <p className="text-amber-200 pt-1">{summary.storage.disclosure}</p>
        </div>
      )}

      {/* 21 AGENTS */}
      {activeTab === 'agents' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {agents.map((a) => (
            <div key={a.agentId} className="border border-slate-800 bg-[#080c12] p-3 rounded">
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular text-cyan-300 font-semibold">{a.name}</span>
                {a.restrictedReadOnly && (
                  <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 border border-amber-500/40 text-amber-300 rounded">
                    READ-ONLY
                  </span>
                )}
              </div>
              <div className="text-slate-400 mt-1">{a.integrationResponsibility}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
