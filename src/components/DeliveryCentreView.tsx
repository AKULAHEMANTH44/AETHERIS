import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  FileCode2,
  Globe,
  Hammer,
  History,
  Layers,
  Lock,
  Package,
  Play,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { approvalDelegation } from '../core/identity/approvalDelegation';
import { deliveryOrchestrator } from '../core/delivery/deliveryOrchestrator';
import { deploymentTargetRegistry } from '../core/delivery/deploymentAdapterManager';
import { environmentManager } from '../core/delivery/environmentManager';
import type { AppTargetPlatform } from '../core/appdevelopment/applicationDevelopmentEngine';
import type { ConfigEnvironmentProfile } from '../core/delivery/deliveryEngine';

type DeliverySubTab =
  | 'delivery'
  | 'environments'
  | 'adapters'
  | 'manifests'
  | 'releases'
  | 'security'
  | 'history';

const ALL_PLATFORMS: AppTargetPlatform[] = [
  'web-app',
  'pwa',
  'react-app',
  'node-app',
  'python-app',
  'rest-api',
  'desktop-scaffold',
  'android-scaffold',
  'cross-platform-mobile-scaffold',
  'ts-library',
];

export function DeliveryCentreView() {
  const [subTab, setSubTab] = useState<DeliverySubTab>('delivery');
  const [appName, setAppName] = useState('enterprise-delivery-portal');
  const [appDesc, setAppDesc] = useState('Production-grade deterministic PWA delivery with health verification');
  const [platform, setPlatform] = useState<AppTargetPlatform>('pwa');
  const [envProfile, setEnvProfile] = useState<ConfigEnvironmentProfile>('production');
  const [adapterId, setAdapterId] = useState('local-static-adapter');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    identityOrchestrator.ensureInitialized();
    const unsub = deliveryOrchestrator.subscribe(refresh);
    refresh();
    return () => unsub();
  }, [refresh]);

  const manifests = deliveryOrchestrator.listManifests();
  const releases = deliveryOrchestrator.listReleases();
  const adapters = deploymentTargetRegistry.listAll();
  const securityEvents = deliveryOrchestrator.listSecurityEvents(50);
  const emergencyStopped = deliveryOrchestrator.isEmergencyStopped();

  const handleExecuteDelivery = async (dryRun: boolean) => {
    const approval = dryRun
      ? undefined
      : approvalDelegation.issueApproval({
          principalId: LOCAL_OWNER_PRINCIPAL_ID,
          action: 'runtime.start',
          resource: `deploy:${appName}`,
        });

    const res = await deliveryOrchestrator.executeEndToEndDelivery({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      prompt: appDesc,
      overrides: {
        appName,
        description: appDesc,
        targetPlatform: platform,
        environmentProfile: envProfile,
        deploymentAdapterId: adapterId,
      },
      approvalId: approval?.approvalId,
      dryRun,
    });

    if (!res.ok) {
      setStatusMsg(`Delivery failed: ${res.error}`);
    } else {
      setStatusMsg(
        `Successfully delivered "${res.manifest?.appName}" (${res.manifest?.targetPlatform}) to endpoint: ${res.deployment?.endpointUrl ?? 'preview'} (Health: ${String(res.health?.healthy)}).`
      );
      setSubTab('manifests');
    }
    refresh();
  };

  const subTabs: Array<{ id: DeliverySubTab; label: string; icon: typeof Layers }> = [
    { id: 'delivery', label: 'End-to-End Delivery', icon: Globe },
    { id: 'environments', label: 'Environments & Config', icon: Wrench },
    { id: 'adapters', label: 'Deployment Adapters', icon: Package },
    { id: 'manifests', label: 'Release Manifests', icon: FileCode2 },
    { id: 'releases', label: 'Active Releases', icon: CheckCircle2 },
    { id: 'security', label: 'Security Review', icon: ShieldAlert },
    { id: 'history', label: 'Audit History', icon: History },
  ];

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#05070b] text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#070a11] px-4 py-3">
        <div>
          <h1 className="font-display text-sm font-semibold tracking-wide text-slate-100">
            Delivery Centre
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Universal End-to-End Digital Product Delivery, Environment Orchestration & Release Verification Engine
          </p>
        </div>

        <div className="flex items-center gap-3 font-mono-tabular text-xs">
          <button
            type="button"
            onClick={() => {
              deliveryOrchestrator.setEmergencyStop(!emergencyStopped, LOCAL_OWNER_PRINCIPAL_ID);
              refresh();
            }}
            className={`inline-flex items-center gap-1.5 border px-4 py-2 text-xs font-semibold transition-colors ${
              emergencyStopped
                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                : 'border-rose-500/60 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>{emergencyStopped ? 'Release Emergency Stop' : 'HULK Emergency Stop'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="flex items-center justify-between border-b border-white/10 bg-[#090e18] px-4 py-2 text-xs text-cyan-200">
          <span className="flex items-center gap-2">
            <Activity className="h-3.5 w-3.5 text-cyan-400" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-slate-400 hover:text-slate-200">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/10 bg-[#060910] px-4 py-1.5">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'border-cyan-400 text-slate-100 bg-white/[0.03]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {subTab === 'delivery' && (
          <div className="mx-auto grid max-w-5xl gap-6">
            <div className="space-y-4 border border-white/10 bg-[#080c14] p-5">
              <h2 className="text-sm font-semibold text-slate-100">End-to-End Product Delivery Pipeline</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Application Name</span>
                  <input
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Target Platform</span>
                  <select
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as AppTargetPlatform)}
                    className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                  >
                    {ALL_PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Environment Profile</span>
                  <select
                    value={envProfile}
                    onChange={(e) => setEnvProfile(e.target.value as ConfigEnvironmentProfile)}
                    className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                  >
                    <option value="development">development</option>
                    <option value="testing">testing</option>
                    <option value="production">production</option>
                  </select>
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Deployment Adapter</span>
                  <select
                    value={adapterId}
                    onChange={(e) => setAdapterId(e.target.value)}
                    className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                  >
                    {adapters.map((a) => (
                      <option key={a.adapterId} value={a.adapterId}>
                        {a.displayName} ({a.isRealAdapter ? 'Real' : 'Mock'})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="text-slate-400">Project Description & Requirements</span>
                <textarea
                  rows={2}
                  value={appDesc}
                  onChange={(e) => setAppDesc(e.target.value)}
                  className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                />
              </label>

              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => void handleExecuteDelivery(true)}
                  className="inline-flex items-center gap-2 border border-white/20 bg-white/5 px-4 py-2 text-xs text-slate-200 hover:bg-white/10"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Dry-Run Delivery Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExecuteDelivery(false)}
                  className="inline-flex items-center gap-2 border border-cyan-400/70 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30"
                >
                  <Hammer className="h-3.5 w-3.5" />
                  <span>Execute Approved End-to-End Delivery</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {subTab === 'environments' && (
          <div className="mx-auto max-w-5xl space-y-4 border border-white/10 bg-[#080c14] p-5">
            <h2 className="text-sm font-semibold text-slate-100">Environment & Configuration Profiles</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {(['development', 'testing', 'production'] as ConfigEnvironmentProfile[]).map((prof) => {
                const cfg = environmentManager.getProfile(prof);
                return (
                  <div key={prof} className="border border-white/10 bg-[#05070b] p-4">
                    <div className="font-semibold text-slate-100 uppercase">{prof}</div>
                    <div className="mt-2 font-mono-tabular text-xs text-slate-400">
                      Valid: {String(cfg?.isValid)} · Variables: {Object.keys(cfg?.variables ?? {}).length}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {subTab === 'adapters' && (
          <div className="mx-auto grid max-w-5xl gap-4 sm:grid-cols-2">
            {adapters.map((a) => (
              <div key={a.adapterId} className="border border-white/10 bg-[#080c14] p-4">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-100">{a.displayName}</div>
                  <span className={`text-xs px-2 py-0.5 ${a.isRealAdapter ? 'bg-emerald-500/20 text-emerald-200' : 'bg-amber-500/20 text-amber-200'}`}>
                    {a.isRealAdapter ? 'Real Adapter' : 'Mock'}
                  </span>
                </div>
                <div className="mt-2 font-mono-tabular text-xs text-slate-400">
                  {a.adapterId} · v{a.version} · Supports: {a.supportedTargets.join(', ')}
                </div>
                <p className="mt-2 text-xs text-slate-300">{a.limitations[0]}</p>
              </div>
            ))}
          </div>
        )}

        {subTab === 'manifests' && (
          <div className="mx-auto max-w-5xl space-y-4 border border-white/10 bg-[#080c14] p-5">
            <h2 className="text-sm font-semibold text-slate-100">Release Manifests ({manifests.length})</h2>
            {manifests.length === 0 ? (
              <p className="text-xs text-slate-400">No delivery manifests generated yet.</p>
            ) : (
              manifests.map((m) => (
                <div key={m.manifestId} className="border border-white/10 bg-[#05070b] p-3 font-mono-tabular text-xs">
                  <div className="text-slate-100">{m.appName} v{m.version} · {m.targetPlatform} · {m.environmentProfile}</div>
                  <div className="mt-1 text-slate-400">
                    Endpoint: {m.deploymentEndpoint ?? 'N/A'} · SHA-256: {m.filesSummary.manifestSha256.slice(0, 12)} · Health Verified: {String(m.healthVerified)}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'releases' && (
          <div className="mx-auto max-w-5xl space-y-4 border border-white/10 bg-[#080c14] p-5">
            <h2 className="text-sm font-semibold text-slate-100">Active Releases ({releases.length})</h2>
            {releases.length === 0 ? (
              <p className="text-xs text-slate-400">No active releases recorded.</p>
            ) : (
              releases.map((r) => (
                <div key={r.releaseId} className="flex justify-between border-b border-white/10 py-2 font-mono-tabular text-xs">
                  <span className="text-slate-100">{r.appName} v{r.version} ({r.targetPlatform})</span>
                  <span className="text-emerald-400">{r.status}</span>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'security' && (
          <div className="mx-auto max-w-5xl space-y-3 border border-white/10 bg-[#080c14] p-5 text-xs">
            <h2 className="text-sm font-semibold text-slate-100">Security Audit Stream</h2>
            {securityEvents.map((e) => (
              <div key={e.eventId} className="border-b border-white/10 py-2 font-mono-tabular">
                <span className="text-slate-200">[{e.agentId}] {e.action}</span> · <span className="text-slate-400">{e.outcome}</span> — {e.reason}
              </div>
            ))}
          </div>
        )}

        {subTab === 'history' && (
          <div className="mx-auto max-w-5xl space-y-3 border border-white/10 bg-[#080c14] p-5 text-xs">
            <h2 className="text-sm font-semibold text-slate-100">Delivery & Verification History</h2>
            <p className="text-slate-400">All lifecycle steps are recorded with deterministic SHA-256 integrity and IAM approvals.</p>
          </div>
        )}
      </div>
    </div>
  );
}
