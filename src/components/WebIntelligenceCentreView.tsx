import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Code2,
  Download,
  FileSearch,
  Globe,
  Hammer,
  History,
  Layers,
  Lock,
  Plus,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { webIntelligenceOrchestrator } from '../core/webintelligence/webIntelligenceOrchestrator';
import { webBrowserSessionManager } from '../core/webintelligence/browserSessionManager';
import { websiteDiscoveryEngine } from '../core/webintelligence/websiteDiscoveryEngine';
import { webPageInspector, type InspectedWebPageBundle } from '../core/webintelligence/webPageInspector';
import { websiteNavigationEngine } from '../core/webintelligence/websiteNavigationEngine';
import { websiteProjectManager } from '../core/webintelligence/websiteProjectManager';
import { websiteDeploymentPlanner } from '../core/webintelligence/websiteDeploymentPlanner';
import { websiteChangeMonitor } from '../core/webintelligence/websiteChangeMonitor';
import { webEvidenceManager } from '../core/webintelligence/webEvidenceManager';
import { webSecurityEngine } from '../core/webintelligence/browserSecurityEngine';
import type { WebsiteTemplateMode } from '../core/webintelligence/webIntelligenceEngine';
import { browserDownloadManager } from '../core/browser/browserDownloadManager';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { browserSecurity } from '../core/browser/browserSecurity';

type WebSubTab =
  | 'sessions'
  | 'explorer'
  | 'research'
  | 'inspector'
  | 'evidence'
  | 'projects'
  | 'builder'
  | 'build_deploy'
  | 'downloads'
  | 'changes'
  | 'security';

export function WebIntelligenceCentreView() {
  const [subTab, setSubTab] = useState<WebSubTab>('sessions');
  const [targetUrl, setTargetUrl] = useState('https://example.org/docs');
  const [sampleHtml, setSampleHtml] = useState(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Public Documentation</title></head><body><main><h1>Aetheris Spec</h1><p>Latency is 14 ms. Status is active.</p><a href="/guide">Guide</a></main></body></html>'
  );
  const [researchQuery, setResearchQuery] = useState('Compare deterministic architecture telemetry');
  const [retainKnowledge, setRetainKnowledge] = useState(false);
  const [lastInspection, setLastInspection] = useState<InspectedWebPageBundle | null>(null);

  const [siteName, setSiteName] = useState('aetheris-portal');
  const [siteDesc, setSiteDesc] = useState('Deterministic status & documentation portal');
  const [siteTemplate, setSiteTemplate] = useState<WebsiteTemplateMode>('web-react-vite');

  const [dlUrl, setDlUrl] = useState('https://example.org/releases/spec.json');
  const [dlName, setDlName] = useState('spec.json');
  const [dlApprovals, setDlApprovals] = useState<Record<string, string>>({});

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    identityOrchestrator.ensureInitialized();
    const unsubs = [
      webIntelligenceOrchestrator.subscribe(refresh),
      webBrowserSessionManager.subscribe(refresh),
      websiteProjectManager.subscribe(refresh),
      webSecurityEngine.subscribe(refresh),
    ];
    refresh();
    return () => unsubs.forEach((u) => u());
  }, [refresh]);

  const capabilities = webBrowserSessionManager.listCapabilities();
  const sessions = webBrowserSessionManager.listSessionsForPrincipal(LOCAL_OWNER_PRINCIPAL_ID);
  const sources = websiteDiscoveryEngine.listSources();
  const evidenceBundles = webEvidenceManager.listBundles();
  const projects = websiteProjectManager.listForPrincipal(LOCAL_OWNER_PRINCIPAL_ID);
  const deployPlans = websiteDeploymentPlanner.listPlans(LOCAL_OWNER_PRINCIPAL_ID);
  const downloads = browserDownloadManager.list();
  const changes = websiteChangeMonitor.listHistory(50);
  const secEvents = webSecurityEngine.listEvents(80);
  const emergencyStopped = webIntelligenceOrchestrator.isEmergencyStopped();

  const handleInspectHtml = () => {
    const res = webPageInspector.inspectProvidedHtml({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      url: targetUrl,
      html: sampleHtml,
      previousHash: websiteChangeMonitor.getLatestHash(targetUrl),
    });
    setLastInspection(res);
    if (res.ok && res.dom) {
      websiteChangeMonitor.recordDomSnapshot(res.url, res.dom);
      setStatusMsg(`Inspected ${res.dom.title} (${res.dom.headings.length} headings, ${res.dom.links.length} links).`);
      setSubTab('inspector');
    } else {
      setStatusMsg(`Inspection blocked/failed: ${res.error}`);
    }
    refresh();
  };

  const handleRunResearch = async () => {
    const out = await webIntelligenceOrchestrator.runWebResearchSession({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      query: researchQuery,
      pages: [{ url: targetUrl, html: sampleHtml, publicationDate: '2026-12-01' }],
      userApprovedRetention: retainKnowledge,
    });
    if (!out.ok) {
      setStatusMsg(`Research blocked: ${out.error}`);
    } else {
      setStatusMsg(
        `Research bundle created (${out.evidenceBundle?.sources.length ?? 0} source, ${out.evidenceBundle?.evidence.length ?? 0} claims).`
      );
      setSubTab('evidence');
    }
    refresh();
  };

  const handleCreateWebsite = async () => {
    const res = await webIntelligenceOrchestrator.createManagedWebsite({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      name: siteName,
      description: siteDesc,
      templateId: siteTemplate,
    });
    if (!res.ok) {
      setStatusMsg(`Website creation blocked: ${res.error}`);
    } else {
      setStatusMsg(
        `Created website "${res.project.name}" (${Object.keys(res.project.filesMap).length} files, A11y=${res.project.accessibility.score}/100).`
      );
      setSubTab('projects');
    }
    refresh();
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto bg-[#03050a] p-3 sm:p-4 text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-[#060910] p-3">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-sm font-bold tracking-[0.18em] text-slate-100">
              UNIVERSAL WEB INTELLIGENCE &amp; WEBSITE OPERATIONS CENTRE
            </h2>
          </div>
          <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-400">
            SSRF &amp; DNS Guard · Isolated Browser Sessions · Provenance Research · Website Builder &amp; Preflight · Zero LLMs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`border px-2.5 py-1 font-mono-tabular text-[10px] tracking-[0.14em] ${
              emergencyStopped
                ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {emergencyStopped ? 'HULK EMERGENCY STOP ACTIVE' : 'WEB SANDBOX GUARD ACTIVE'}
          </span>

          <button
            type="button"
            onClick={() => {
              if (emergencyStopped) {
                identityOrchestrator.clearEmergencyStop();
                browserSecurity.setEmergencyStop(false, 'owner');
              } else {
                webIntelligenceOrchestrator.triggerEmergencyStop('Owner activated HULK stop in Web Intelligence Centre');
              }
              refresh();
            }}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] ${
              emergencyStopped
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>{emergencyStopped ? 'CLEAR HULK STOP' : 'HULK EMERGENCY STOP'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="border border-cyan-500/35 bg-cyan-950/35 px-3 py-2 font-mono-tabular text-xs text-cyan-200">
          {statusMsg}
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b border-white/10 pb-2">
        {(
          [
            { id: 'sessions', label: `SESSIONS (${sessions.length})`, icon: Activity },
            { id: 'explorer', label: `EXPLORER (${sources.length})`, icon: Globe },
            { id: 'research', label: 'RESEARCH', icon: Search },
            { id: 'inspector', label: 'PAGE INSPECTOR', icon: FileSearch },
            { id: 'evidence', label: `EVIDENCE (${evidenceBundles.length})`, icon: Layers },
            { id: 'projects', label: `SITE PROJECTS (${projects.length})`, icon: Code2 },
            { id: 'builder', label: 'WEBSITE BUILDER', icon: Plus },
            { id: 'build_deploy', label: `BUILD & DEPLOY (${deployPlans.length})`, icon: Hammer },
            { id: 'downloads', label: `DOWNLOADS (${downloads.length})`, icon: Download },
            { id: 'changes', label: `CHANGES (${changes.length})`, icon: History },
            { id: 'security', label: `SECURITY (${secEvents.length})`, icon: Lock },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 border px-2 py-1.5 font-mono-tabular text-[10px] tracking-[0.11em] ${
                active
                  ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200'
                  : 'border-white/10 bg-[#060910] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3 w-3" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'sessions' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 font-mono-tabular">
          <div className="border border-white/10 bg-[#060910] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-100">BROWSER ADAPTER CAPABILITIES</h3>
              <button
                type="button"
                onClick={() => {
                  const s = webBrowserSessionManager.openIsolatedSession({
                    callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
                    initialUrl: targetUrl,
                  });
                  setStatusMsg(s.ok ? `Opened isolated session ${s.context.sessionId}.` : s.error);
                  refresh();
                }}
                className="border border-cyan-400/50 bg-cyan-500/15 px-2.5 py-1 text-[10px] text-cyan-200"
              >
                + OPEN ISOLATED SESSION
              </button>
            </div>
            {capabilities.map((b) => (
              <div key={b.browserId} className="border border-white/8 bg-[#03050a] p-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100">{b.displayName}</span>
                  <span className="text-emerald-300">{b.protocol.toUpperCase()}</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Native={String(b.canLaunchNative)} · Screenshot={String(b.canScreenshot)} · Installed={String(b.installed)}
                </div>
              </div>
            ))}
          </div>

          <div className="border border-white/10 bg-[#060910] p-3 space-y-2">
            <h3 className="text-xs font-semibold text-slate-100">ISOLATED PRINCIPAL SESSIONS</h3>
            {sessions.length === 0 ? (
              <p className="text-xs text-slate-500">No active or recent sessions.</p>
            ) : (
              sessions.map((s) => (
                <div key={s.sessionId} className="flex items-center justify-between border border-white/8 bg-[#03050a] p-2 text-[11px]">
                  <div>
                    <div className="font-semibold text-slate-100">{s.sessionId} ({s.state})</div>
                    <div className="text-[10px] text-slate-400">
                      Profile: {s.isolatedProfileLabel} · Tabs: {s.tabCount} · URL: {s.currentUrl}
                    </div>
                  </div>
                  {s.state === 'ACTIVE' && (
                    <button
                      type="button"
                      onClick={() => {
                        webBrowserSessionManager.closeSession(s.sessionId, LOCAL_OWNER_PRINCIPAL_ID);
                        refresh();
                      }}
                      className="border border-rose-400/50 px-2 py-0.5 text-[10px] text-rose-200"
                    >
                      CLOSE
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'explorer' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-2">
          <h3 className="text-xs font-semibold text-slate-100">REGISTERED PUBLIC &amp; LOCAL SOURCES</h3>
          {sources.map((s) => (
            <div key={s.sourceId} className="border border-white/8 bg-[#03050a] p-2 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">{s.label}</span>
                <span className="text-cyan-300">{s.kind}</span>
              </div>
              <div className="text-[10px] text-slate-400">
                URL: {s.baseUrl} · Robots Respected: {String(s.respectsRobots)} · Rate Limit: {s.rateLimitMs} ms
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'research' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-100">DETERMINISTIC WEB RESEARCH WORKSPACE</h3>
          <input
            value={researchQuery}
            onChange={(e) => setResearchQuery(e.target.value)}
            className="w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
            placeholder="Research objective"
          />
          <input
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            className="w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
            placeholder="Target public or loopback URL"
          />
          <textarea
            rows={5}
            value={sampleHtml}
            onChange={(e) => setSampleHtml(e.target.value)}
            className="w-full border border-white/15 bg-[#03050a] p-2 text-xs text-slate-100"
          />
          <label className="flex items-center gap-2 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={retainKnowledge}
              onChange={(e) => setRetainKnowledge(e.target.checked)}
            />
            Approve retaining extracted claims in Phase 19 Knowledge Index
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleInspectHtml}
              className="border border-cyan-400/50 bg-cyan-500/15 px-3 py-1.5 text-[10px] text-cyan-200"
            >
              INSPECT DOM &amp; STRUCTURED DATA
            </button>
            <button
              type="button"
              onClick={() => void handleRunResearch()}
              className="border border-emerald-400/50 bg-emerald-500/15 px-3 py-1.5 text-[10px] text-emerald-200"
            >
              RUN EVIDENCE-LINKED RESEARCH
            </button>
          </div>
        </div>
      )}

      {subTab === 'inspector' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-2">
          <h3 className="text-xs font-semibold text-slate-100">UNTRUSTED PAGE &amp; ACCESSIBILITY INSPECTOR</h3>
          {!lastInspection || !lastInspection.dom ? (
            <p className="text-xs text-slate-500">Run an inspection from the Research tab to inspect DOM elements.</p>
          ) : (
            <div className="space-y-2 text-[11px]">
              <div className="border border-amber-500/40 bg-amber-950/30 p-2 text-amber-200">
                {lastInspection.dom.untrustedContentNotice}
              </div>
              <div className="text-slate-200">
                Title: <span className="font-semibold">{lastInspection.dom.title}</span> · Hash: {lastInspection.dom.contentHash} · Injection Flags: {lastInspection.dom.promptInjectionFlags.join(', ') || 'none'}
              </div>
              <div className="text-slate-400">
                Headings: {lastInspection.dom.headings.length} · Links: {lastInspection.dom.links.length} · Accessible Elements: {lastInspection.dom.accessibleElements.length}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'evidence' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-2">
          <h3 className="text-xs font-semibold text-slate-100">WEB EVIDENCE, CONFLICTS &amp; CITATIONS</h3>
          {evidenceBundles.length === 0 ? (
            <p className="text-xs text-slate-500">No evidence bundles built yet.</p>
          ) : (
            evidenceBundles.map((b) => (
              <div key={b.bundleId} className="border border-white/8 bg-[#03050a] p-2 text-[11px] space-y-1">
                <div className="font-semibold text-slate-100">{b.query}</div>
                <div className="text-[10px] text-slate-400">
                  Sources: {b.sources.length} · Claims: {b.evidence.length} · Conflicts: {b.conflictingClaimsCount} · Outdated: {b.outdatedClaimsCount} · Indexed: {b.indexedRecordIds.length}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'projects' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-2">
          <h3 className="text-xs font-semibold text-slate-100">LOCAL WEBSITE PROJECTS &amp; INVENTORIES</h3>
          {projects.length === 0 ? (
            <p className="text-xs text-slate-500">No website projects yet. Use Website Builder to generate one.</p>
          ) : (
            projects.map((p) => (
              <div key={p.projectId} className="border border-white/8 bg-[#03050a] p-2.5 text-[11px] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100">{p.name} ({p.templateId})</span>
                  <span className="text-emerald-300">A11y: {p.accessibility.score}/100</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Files: {Object.keys(p.filesMap).length} · Routes: {p.routes.length} · Components: {p.components.length} · Backups: {p.backups.length}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const planRes = websiteDeploymentPlanner.prepareDeploymentPlan({
                        projectId: p.projectId,
                        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
                      });
                      setStatusMsg(planRes.ok ? `Deployment plan ${planRes.plan.planId} (${planRes.plan.readinessState}).` : planRes.error);
                      setSubTab('build_deploy');
                      refresh();
                    }}
                    className="border border-cyan-400/50 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-200"
                  >
                    PREPARE DEPLOYMENT PLAN
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pkg = websiteProjectManager.exportPackage(p.projectId, LOCAL_OWNER_PRINCIPAL_ID);
                      setStatusMsg(pkg.ok ? `Exported manifest (${pkg.fileCount} files, checksum ${pkg.checksum}).` : pkg.error);
                      refresh();
                    }}
                    className="border border-emerald-400/50 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-200"
                  >
                    EXPORT PACKAGE
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'builder' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-100">WEBSITE BUILDER (PHASE 26 &amp; 27 INTEGRATION)</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              className="border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
              placeholder="Project slug"
            />
            <select
              value={siteTemplate}
              onChange={(e) => setSiteTemplate(e.target.value as WebsiteTemplateMode)}
              className="border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="web-react-vite">React + Vite Website (web-react-vite)</option>
              <option value="web-ts-vite">TypeScript + Vite Website (web-ts-vite)</option>
              <option value="web-landing-page">Responsive Landing Page (web-landing-page)</option>
              <option value="web-html-js">Static HTML/CSS/JS Site (web-html-js)</option>
              <option value="web-dashboard">Web Telemetry Dashboard (web-dashboard)</option>
            </select>
          </div>
          <input
            value={siteDesc}
            onChange={(e) => setSiteDesc(e.target.value)}
            className="w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
            placeholder="Website description"
          />
          <button
            type="button"
            onClick={() => void handleCreateWebsite()}
            className="border border-emerald-400/50 bg-emerald-500/15 px-3 py-1.5 text-[10px] text-emerald-200"
          >
            GENERATE WEBSITE BLUEPRINT &amp; PREVIEW FILES
          </button>
        </div>
      )}

      {subTab === 'build_deploy' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-2">
          <h3 className="text-xs font-semibold text-slate-100">BUILD VERIFICATION &amp; DEPLOYMENT PLANS</h3>
          {deployPlans.length === 0 ? (
            <p className="text-xs text-slate-500">No deployment plans prepared yet.</p>
          ) : (
            deployPlans.map((pl) => (
              <div key={pl.planId} className="border border-white/8 bg-[#03050a] p-2.5 text-[11px] space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100">{pl.projectName}</span>
                  <span className="text-amber-300">{pl.readinessState}</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Command: {pl.buildCommand} · Assets: {pl.assetFiles.length} · Confirmed: {String(pl.confirmedByAdapter)}
                </div>
                <div className="text-[10px] text-slate-300">{pl.note}</div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'downloads' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-100">APPROVAL-CONTROLLED DOWNLOADS</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={dlUrl}
              onChange={(e) => setDlUrl(e.target.value)}
              className="border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
            />
            <input
              value={dlName}
              onChange={(e) => setDlName(e.target.value)}
              className="border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const res = websiteNavigationEngine.prepareDownload({
                callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
                url: dlUrl,
                filename: dlName,
                destinationDir: '/workspace/downloads',
                authorizedDirs: ['/workspace/downloads'],
                expectedSizeBytes: 1024,
              });
              if (res.ok) {
                setDlApprovals((prev) => ({ ...prev, [res.download.downloadId]: res.approvalId }));
                setStatusMsg(`Download ${res.download.safeFilename} staged for explicit approval.`);
              } else {
                setStatusMsg(`Download blocked: ${res.error}`);
              }
              refresh();
            }}
            className="border border-cyan-400/50 bg-cyan-500/15 px-3 py-1 text-[10px] text-cyan-200"
          >
            STAGE &amp; VALIDATE DOWNLOAD
          </button>

          {downloads.map((d) => (
            <div key={d.downloadId} className="flex items-center justify-between border border-white/8 bg-[#03050a] p-2 text-[11px]">
              <div>
                <div className="font-semibold text-slate-100">{d.safeFilename} [{d.status}]</div>
                <div className="text-[10px] text-slate-400">{d.destinationPath}</div>
              </div>
              {d.status === 'awaiting_approval' && (
                <button
                  type="button"
                  onClick={() => {
                    const r = websiteNavigationEngine.approveDownload({
                      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
                      downloadId: d.downloadId,
                      approvalId: dlApprovals[d.downloadId],
                    });
                    setStatusMsg(r.ok ? `Approved download ${d.safeFilename}.` : r.error ?? 'Denied');
                    refresh();
                  }}
                  className="border border-emerald-400/50 px-2 py-0.5 text-[10px] text-emerald-200"
                >
                  APPROVE
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {subTab === 'changes' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-1.5">
          <h3 className="text-xs font-semibold text-slate-100">WEBSITE CHANGE MONITOR HISTORY</h3>
          {changes.map((c) => (
            <div key={c.snapshotId} className="border border-white/8 bg-[#03050a] p-2 text-[11px]">
              <div className="flex justify-between">
                <span className="font-semibold text-slate-100">{c.targetRef}</span>
                <span className={c.changed ? 'text-amber-300' : 'text-emerald-300'}>
                  {c.changed ? `CHANGED (${c.byteDelta} B)` : 'UNCHANGED'}
                </span>
              </div>
              <div className="text-[10px] text-slate-400">
                Hash: {c.currentHash} · Added headings: {c.addedHeadings.length} · Removed: {c.removedHeadings.length}
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'security' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-1.5">
          <h3 className="text-xs font-semibold text-slate-100">WEB &amp; BROWSER SECURITY AUDIT EVENTS</h3>
          {secEvents.map((e) => (
            <div key={e.eventId} className="border border-white/8 bg-[#03050a] p-2 text-[11px]">
              <div className="flex justify-between">
                <span className="font-semibold text-slate-100">[{e.agentId.toUpperCase()}] {e.action}</span>
                <span className={e.outcome === 'allowed' ? 'text-emerald-300' : 'text-rose-300'}>{e.outcome}</span>
              </div>
              <div className="text-[10px] text-slate-400">{e.target} — {e.reason}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
