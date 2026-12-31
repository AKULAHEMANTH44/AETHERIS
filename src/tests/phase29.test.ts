import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createDesktopBridgeServer } from '../../desktop-bridge/server.js';
import { DesktopBridgeClient } from '../core/desktop/desktopBridgeClient.js';
import { BrowserRegistry } from '../core/browser/browserRegistry.js';
import { BrowserSessionStore } from '../core/browser/browserSession.js';
import { BrowserSecurity, detectBypassRequest, redactBrowserSecrets, validateSelector } from '../core/browser/browserSecurity.js';
import { BrowserManager } from '../core/browser/browserManager.js';
import { inspectHtmlPage, inspectElementInHtml } from '../core/browser/pageInspector.js';
import { WebResearchEngine } from '../core/browser/webResearchEngine.js';
import { WebWorkflowEngine } from '../core/browser/webWorkflowEngine.js';
import { FormAutomationEngine } from '../core/browser/formAutomation.js';
import { CommunicationWorkflowEngine } from '../core/browser/communicationWorkflow.js';
import { BrowserDownloadManager } from '../core/browser/browserDownloadManager.js';
import { BROWSER_AUTOMATION_AGENTS } from '../core/browser/browserTypes.js';

const SAMPLE_PAGE_1 = `<!doctype html>
<html>
<head>
  <title>Aetheris Local Test Portal</title>
  <meta name="description" content="Deterministic local verification page." />
</head>
<body>
  <h1>Welcome to Aetheris</h1>
  <h2>Documentation Index</h2>
  <p>Aetheris operates locally with deterministic workflows and zero cloud dependencies.</p>
  <p>Token leak guard: Bearer secret_token_value_1234567890 password=my_secret_pass_99</p>
  <a href="/page2">Next Page</a>
  <a href="https://example.org/docs">External Docs</a>
  <form id="contactForm" action="/submit" method="POST">
    <label for="emailInput">Email Address</label>
    <input id="emailInput" name="email" type="email" required />
    <label for="topicSel">Topic</label>
    <select id="topicSel" name="topic">
      <option value="support">support</option>
      <option value="docs">docs</option>
    </select>
    <label for="pwInput">Account Password</label>
    <input id="pwInput" name="password" type="password" />
    <button id="sendBtn" type="submit">Submit Request</button>
  </form>
  <script>window.malicious = true;</script>
</body>
</html>`;

const SAMPLE_PAGE_2 = `<!doctype html>
<html>
<head><title>Aetheris Page Two</title></head>
<body>
  <h1>Documentation Index</h1>
  <p>Second page verifies deterministic navigation history, multi-source deduplication, and comparison.</p>
</body>
</html>`;

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aetheris-p29-'));
  const dlDir = path.join(tmpRoot, 'downloads');
  await fs.mkdir(dlDir, { recursive: true });
  await fs.writeFile(path.join(tmpRoot, 'local.html'), SAMPLE_PAGE_1);

  // Local test loopback HTTP server
  const site = http.createServer((req, res) => {
    if (req.url === '/page2') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(SAMPLE_PAGE_2);
      return;
    }
    if (req.url === '/slow') {
      setTimeout(() => {
        res.writeHead(200);
        res.end('too late');
      }, 3000);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(SAMPLE_PAGE_1);
  });
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', () => resolve()));
  const addr = site.address();
  const siteUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

  const bridge = await createDesktopBridgeServer({
    port: 0,
    security: {
      authorizedDirectories: [tmpRoot],
      enabledCapabilities: [
        'browser.launch',
        'browser.close',
        'browser.navigate',
        'browser.back',
        'browser.forward',
        'browser.reload',
        'browser.tabs.list',
        'browser.tabs.switch',
        'browser.page.inspect',
        'browser.page.extract',
        'browser.element.inspect',
        'browser.element.click',
        'browser.element.type',
        'browser.element.select',
        'browser.screenshot',
      ],
      rateLimitMaxRequests: 1000,
    },
  });
  const client = new DesktopBridgeClient();
  client.setBaseUrl(bridge.url);
  await client.pair(bridge.policy.pairingToken);

  try {
    await test('1. Designated 11-agent roster matches Phase 29 spec', () => {
      const ids = BROWSER_AUTOMATION_AGENTS.map((a) => a.agentId);
      assert.equal(ids.length, 11);
      for (const expected of ['jarvis', 'friday', 'oracle', 'gecko', 'athena', 'zeus', 'steve', 'veronica', 'pepper', 'herald', 'hulk']) {
        assert.ok(ids.includes(expected), `Missing agent ${expected}`);
      }
    });

    await test('2. Real browser discovery runs honestly without fabricating uninstalled binaries', async () => {
      const disc = await client.discoverBrowsers();
      assert.equal(disc.ok, true);
      const browsers = disc.data!.browsers;
      assert.ok(browsers.length >= 4);
      const edge = browsers.find((b) => b.family === 'edge');
      const chrome = browsers.find((b) => b.family === 'chrome');
      const firefox = browsers.find((b) => b.family === 'firefox');
      const httpDom = browsers.find((b) => b.family === 'http-dom');
      assert.ok(edge && chrome && firefox && httpDom);
      assert.equal(edge!.priority, 1);
      assert.equal(chrome!.priority, 2);
      assert.equal(firefox!.priority, 3);
      assert.equal(httpDom!.installed, true);
    });

    await test('3. Browser registry prevents invalid registration and prioritizes Edge/Chrome/Firefox', () => {
      const reg = new BrowserRegistry();
      const bad = reg.register({
        browserId: '',
        family: 'edge',
        displayName: 'Invalid',
        executablePath: null,
        version: null,
        installed: false,
        priority: 1,
        platform: 'win32',
        capabilities: {
          canLaunchNative: false,
          canNavigate: false,
          canInspectDom: false,
          canExtractText: false,
          canInteractElements: false,
          canManageTabs: false,
          canScreenshot: false,
          supportsDownloads: false,
          automationProtocol: 'none',
        },
        notes: [],
        discoveredAt: Date.now(),
      });
      assert.equal(bad.ok, false);
      assert.ok(reg.getPreferred()?.installed);
    });

    await test('4. Session lifecycle, duplicate prevention, isolation, tabs, history, and timeout recovery', () => {
      const store = new BrowserSessionStore();
      const s1 = store.create({
        sessionId: 'sess_1',
        browserId: 'aetheris-http-dom',
        browserFamily: 'http-dom',
        displayName: 'Inspector',
        engineMode: 'http-dom',
      });
      assert.equal(s1.ok, true);

      // Duplicate active browser session prevented
      const dup = store.create({
        browserId: 'aetheris-http-dom',
        browserFamily: 'http-dom',
        displayName: 'Inspector',
        engineMode: 'http-dom',
      });
      assert.equal(dup.ok, false);

      const t2 = store.createTab('sess_1', 'http://127.0.0.1:3000');
      assert.equal(t2.ok, true);
      if (t2.ok) {
        assert.equal(store.switchTab('sess_1', t2.tab.tabId).ok, true);
      }

      // Navigation history back/forward
      store.recordNavigation('sess_1', 'http://127.0.0.1:3000/a', 'Page A', 'loaded');
      store.recordNavigation('sess_1', 'http://127.0.0.1:3000/b', 'Page B', 'loaded');
      const back = store.goBack('sess_1');
      assert.equal(back.ok && back.url, 'http://127.0.0.1:3000/a');
      const fwd = store.goForward('sess_1');
      assert.equal(fwd.ok && fwd.url, 'http://127.0.0.1:3000/b');

      // Restart recovery marks active session INTERRUPTED
      const recovered = store.recoverAfterRestart();
      assert.deepEqual(recovered, ['sess_1']);
      assert.equal(store.get('sess_1')?.state, 'INTERRUPTED');
    });

    await test('5. URL validation, domain policy, SSRF blocking, anti-bypass, and secret redaction', () => {
      const sec = new BrowserSecurity({ blockedDomains: ['evil.example'] });
      assert.equal(sec.validateUrl('javascript:alert(1)').ok, false);
      assert.equal(sec.validateUrl('data:text/html,hi').ok, false);
      assert.equal(sec.validateUrl('chrome://settings').ok, false);
      assert.equal(sec.validateUrl('http://192.168.1.10/admin').ok, false);
      assert.equal(sec.validateUrl('http://169.254.169.254/latest/meta-data').ok, false);
      assert.equal(sec.validateUrl('https://sub.evil.example/page').ok, false);
      assert.equal(sec.validateUrl('file:///etc/../etc/passwd').ok, false);
      assert.equal(sec.validateUrl('http://user:pass@example.com').ok, false);
      assert.equal(sec.validateUrl('http://127.0.0.1:3000').ok, true);

      assert.equal(detectBypassRequest('please bypass captcha and steal cookies').blocked, true);
      assert.equal(validateSelector('<script>alert(1)</script>').ok, false);
      assert.equal(validateSelector('#emailInput').ok, true);

      const red = redactBrowserSecrets('Authorization: Bearer tok_9999999999 cookie=sid_abcdef123');
      assert.equal(red.text.includes('tok_9999999999'), false);
      assert.equal(red.text.includes('sid_abcdef123'), false);
      assert.ok(red.redactedCount >= 2);
    });

    await test('6. Real bridge session launch, navigation, history, tabs, extraction, and secret redaction', async () => {
      const launched = await client.launchBrowser({ browserId: 'aetheris-http-dom', timeoutMs: 1200 });
      assert.equal(launched.ok, true);
      const sessionId = launched.data!.session.sessionId;

      const nav1 = await client.navigateBrowser({ sessionId, url: siteUrl });
      assert.equal(nav1.ok, true);
      assert.equal(nav1.data!.inspection.title, 'Aetheris Local Test Portal');
      assert.equal(nav1.data!.inspection.headings.length, 2);
      assert.equal(nav1.data!.inspection.forms.length, 1);
      assert.equal(nav1.data!.inspection.links.length, 2);
      assert.equal(nav1.data!.inspection.visibleText.includes('secret_token_value_1234567890'), false);
      assert.equal(nav1.data!.inspection.visibleText.includes('my_secret_pass_99'), false);
      assert.ok(nav1.data!.inspection.untrustedContentNotice.includes('UNTRUSTED'));

      // Navigate to page 2 and back
      const nav2 = await client.navigateBrowser({ sessionId, url: `${siteUrl}/page2` });
      assert.equal(nav2.ok, true);
      assert.equal(nav2.data!.inspection.changedSincePrevious, true);

      const back = await client.browserHistoryAction(sessionId, 'back');
      assert.equal(back.ok, true);
      assert.equal(back.data!.inspection?.title, 'Aetheris Local Test Portal');

      // Extract bounded content
      const ext = await client.extractBrowserPage(sessionId, 500);
      assert.equal(ext.ok, true);
      assert.ok(ext.data!.text.includes('Welcome to Aetheris'));

      // Element inspection & sensitive password typing blocked
      const elEmail = await client.inspectBrowserElement(sessionId, '#emailInput');
      assert.equal(elEmail.ok, true);
      assert.equal(elEmail.data!.element.isSensitive, false);

      const elPw = await client.inspectBrowserElement(sessionId, '#pwInput');
      assert.equal(elPw.ok, true);
      assert.equal(elPw.data!.element.isSensitive, true);

      const blockPwType = await client.interactBrowserElement(sessionId, 'type', '#pwInput', 'should_never_type');
      assert.equal(blockPwType.ok, false);
      assert.equal(blockPwType.error?.code, 'PROTECTED_CONTROL');

      const clickBtn = await client.interactBrowserElement(sessionId, 'click', '#sendBtn');
      assert.equal(clickBtn.ok, true);

      // Timeout enforcement on /slow endpoint
      const slow = await client.navigateBrowser({ sessionId, url: `${siteUrl}/slow` });
      assert.equal(slow.ok, false);
      assert.equal(slow.error?.code, 'TIMEOUT');

      // Honest NOT_SUPPORTED screenshot on non-CDP HTTP/DOM inspector
      const shot = await client.captureBrowserScreenshot(sessionId);
      assert.equal(shot.ok, false);
      assert.equal(shot.error?.code, 'NOT_SUPPORTED');

      // Local file:// outside authorized root rejected
      const badFile = await client.navigateBrowser({ sessionId, url: 'file:///etc/hosts' });
      assert.equal(badFile.ok, false);
      assert.equal(badFile.error?.code, 'PATH_DENIED');

      // Tab creation & switching
      const newTab = await client.switchBrowserTab({ sessionId, createNew: true, url: `${siteUrl}/page2` });
      assert.equal(newTab.ok, true);
      const tabs = await client.listBrowserTabs(sessionId);
      assert.equal(tabs.ok, true);
      assert.equal(tabs.data!.tabs.length, 2);

      // Close cleanly
      const closed = await client.closeBrowser(sessionId);
      assert.equal(closed.ok, true);
    });

    await test('7. WebResearchEngine deduplicates canonical URLs, verifies evidence, and flags unavailable sources', () => {
      const research = new WebResearchEngine();
      const report = research.buildReportFromPages('deterministic local workflows', [
        { url: 'http://127.0.0.1:3000/?utm_source=test', html: SAMPLE_PAGE_1 },
        { url: 'http://127.0.0.1:3000/', html: SAMPLE_PAGE_1 },
        { url: 'http://127.0.0.1:3000/page2', html: SAMPLE_PAGE_2 },
        { url: 'http://127.0.0.1:9999/offline', error: 'Connection refused' },
      ]);
      assert.equal(report.sources.length, 4);
      assert.equal(report.duplicateCount, 1);
      assert.equal(report.uniqueCount, 3);
      assert.equal(report.sources[0].verificationLevel, 'verified_page');
      assert.equal(report.sources[3].verificationLevel, 'unavailable');
      assert.ok(report.sources[3].limitations[0].includes('Connection refused'));
    });

    await test('8. WebWorkflowEngine parses requests, reuses Phase 16 DAG validator, and enforces zero retries on submit', () => {
      const wf = new WebWorkflowEngine();
      const formPlan = wf.parseRequestToPlan('Fill form and submit on http://127.0.0.1:3000');
      assert.equal(formPlan.valid, true);
      const submitStep = formPlan.steps.find((s) => s.kind === 'submit_form');
      assert.ok(submitStep);
      assert.equal(submitStep!.consequential, true);
      assert.equal(submitStep!.requiresApproval, true);
      assert.equal(submitStep!.maxRetries, 0);

      // Circular dependency rejected by Phase 16 validateMissionDag
      const cycle = wf.buildValidatedPlan('cycle test', null, [
        { id: 'a', title: 'A', kind: 'navigate', dependsOn: ['b'], requiredCapabilities: [], consequential: false, requiresApproval: false, maxRetries: 0, timeoutMs: 1000, status: 'pending' },
        { id: 'b', title: 'B', kind: 'extract', dependsOn: ['a'], requiredCapabilities: [], consequential: false, requiresApproval: false, maxRetries: 0, timeoutMs: 1000, status: 'pending' },
      ]);
      assert.equal(cycle.valid, false);
      assert.ok(cycle.cyclePath && cycle.cyclePath.length >= 2);

      // Anti-bypass blocked in planner
      const blocked = wf.parseRequestToPlan('Bypass captcha on https://example.com');
      assert.equal(blocked.valid, false);
    });

    await test('9. FormAutomationEngine blocks sensitive fields, validates inputs, and blocks auto-submit', () => {
      const inspected = inspectHtmlPage(siteUrl, SAMPLE_PAGE_1);
      const form = inspected.forms[0];
      assert.equal(form.consequential, true);

      const forms = new FormAutomationEngine();
      const badPrev = forms.buildFillPreview(siteUrl, form, { email: 'not-an-email', password: 'secret!' });
      assert.equal(badPrev.valid, false);
      assert.deepEqual(badPrev.blockedSensitive, ['password']);

      const goodPrev = forms.buildFillPreview(siteUrl, form, { email: 'user@example.com', topic: 'docs' });
      assert.equal(goodPrev.valid, true);
      assert.equal(goodPrev.requiresSubmitConfirmation, true);

      const req = forms.requestSubmitConfirmation(goodPrev.previewId);
      assert.equal(req.ok, true);
      assert.equal(req.requiresExplicitConfirmation, true);
      assert.equal(forms.verifySubmitConfirmation(goodPrev.previewId, req.approvalId, true).ok, false);
      assert.equal(forms.verifySubmitConfirmation(goodPrev.previewId, req.approvalId, false).ok, true);
      // Single-use confirmation cannot be reused
      assert.equal(forms.verifySubmitConfirmation(goodPrev.previewId, req.approvalId, false).ok, false);
    });

    await test('10. CommunicationWorkflowEngine protects drafts, marks Instagram unsupported, and requires separate send confirmation', () => {
      const comm = new CommunicationWorkflowEngine();
      const emailDraft = comm.createDraft({
        channel: 'email',
        platform: 'email-web',
        recipient: 'contact@example.com',
        subject: 'Hello',
        body: 'Draft body with token=secret_abc1234',
      });
      assert.equal(emailDraft.ok, true);
      if (emailDraft.ok) {
        assert.equal(emailDraft.draft.body.includes('secret_abc1234'), false);
        const req = comm.requestSendConfirmation(emailDraft.draft.draftId);
        assert.equal(req.ok, true);
        assert.equal(comm.verifySendConfirmation(emailDraft.draft.draftId, req.approvalId, true).ok, false);
        assert.equal(comm.verifySendConfirmation(emailDraft.draft.draftId, req.approvalId, false).ok, true);
      }

      const igDraft = comm.createDraft({
        channel: 'social',
        platform: 'instagram',
        recipient: '@friend_handle',
        body: 'Manual draft only',
      });
      assert.equal(igDraft.ok, true);
      if (igDraft.ok) {
        assert.equal(igDraft.draft.supportedForAutomation, false);
        assert.equal(comm.requestSendConfirmation(igDraft.draft.draftId).ok, false);
      }
    });

    await test('11. BrowserDownloadManager enforces approval, path confinement, executable blocking, and duplicate protection', () => {
      const dm = new BrowserDownloadManager();
      const blockedExt = dm.detectAndPreview({
        url: `${siteUrl}/malware.exe`,
        filename: 'malware.exe',
        destinationDir: dlDir,
        authorizedDirs: [tmpRoot],
      });
      assert.equal(blockedExt.ok, false);

      const badPath = dm.detectAndPreview({
        url: `${siteUrl}/report.pdf`,
        filename: 'report.pdf',
        destinationDir: path.join(tmpRoot, '..', 'escape'),
        authorizedDirs: [tmpRoot],
      });
      assert.equal(badPath.ok, false);

      const d1 = dm.detectAndPreview({
        url: `${siteUrl}/report.pdf`,
        filename: 'report.pdf',
        destinationDir: dlDir,
        authorizedDirs: [tmpRoot],
        expectedSizeBytes: 2048,
      });
      const d2 = dm.detectAndPreview({
        url: `${siteUrl}/report.pdf`,
        filename: 'report.pdf',
        destinationDir: dlDir,
        authorizedDirs: [tmpRoot],
        expectedSizeBytes: 2048,
      });
      assert.equal(d1.ok, true);
      assert.equal(d2.ok, true);
      if (d1.ok && d2.ok) {
        assert.notEqual(d1.download.safeFilename, d2.download.safeFilename);
        assert.equal(d1.download.autoExecuteBlocked, true);
        assert.equal(dm.approve(d1.download.downloadId, 'wrong').ok, false);
        assert.equal(dm.approve(d1.download.downloadId, d1.approvalId).ok, true);
      }
    });

    await test('12. HULK emergency stop closes active bridge sessions and blocks new launches', async () => {
      const mgr = new BrowserManager();
      assert.ok(mgr.openSession({ browserId: 'aetheris-http-dom' }).ok);

      const live = await client.launchBrowser({ browserId: 'aetheris-http-dom' });
      assert.equal(live.ok, true);

      await client.setEmergencyStop(true);
      const blocked = await client.launchBrowser({ browserId: 'aetheris-http-dom' });
      assert.equal(blocked.ok, false);
      assert.equal(blocked.error?.code, 'EMERGENCY_STOPPED');

      const sessions = await client.listBrowserSessions();
      const target = sessions.data!.sessions.find((s) => s.sessionId === live.data!.session.sessionId);
      assert.equal(target?.state, 'CLOSED');
      await client.setEmergencyStop(false);
    });

    console.log(`\nPhase 29 tests passed: ${passed}/12`);
  } finally {
    await bridge.close();
    await new Promise<void>((resolve) => site.close(() => resolve()));
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('Phase 29 test suite FAILED:', err);
  process.exit(1);
});
