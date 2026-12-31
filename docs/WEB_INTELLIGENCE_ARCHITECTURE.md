# Web Intelligence Architecture (Phase 38)

## Overview
Phase 38 introduces the **Universal Web Intelligence, Browser Research & Website Operations Engine** under `src/core/webintelligence/` and its operator cockpit in `src/components/WebIntelligenceCentreView.tsx`.

Every component is **100% deterministic, local-first, and operates with zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys, and zero Kaggle dependencies**.

## 15 Core Modules (`src/core/webintelligence/`)
1. `webIntelligenceEngine.ts` — Shared types, limits (`MAX_FETCH_BYTES = 2 MB`, `MAX_REDIRECT_HOPS = 5`, `MAX_SESSIONS_PER_PRINCIPAL = 4`, `RATE_LIMIT_PER_DOMAIN_MS = 1000`, `DEFAULT_WEB_APPROVAL_TTL_MS = 120s`, `MAX_WEBSITE_FILES = 100`), and state types.
2. `browserSecurityEngine.ts` — SSRF, obfuscated-IP, DNS rebinding, redirect-chain, `robots.txt`, per-domain rate limit, and prompt-injection/XSS guards integrated with Phases 29, 32, and 33.
3. `browserSessionManager.ts` — Isolated per-principal browser sessions, tab management, capability detection, idle cleanup, and restart recovery (`INTERRUPTED`).
4. `websiteDiscoveryEngine.ts` — Public source registry, validated search URL construction, and internal/canonical/sitemap route discovery.
5. `webResearchPlanner.ts` — Integrates Phase 35 `parseResearchRequest` and `buildResearchPlan` with URL extraction and anti-bypass checks.
6. `webPageInspector.ts` — Hop-by-hop redirect-checked HTTP/loopback fetcher (`fetchSafeUrl`), DOM & structured extraction, and honest native screenshot delegation.
7. `domExtractionEngine.ts` — Zero-script HTML DOM extractor extracting headings, links, images (`alt`), tables, and accessible UI elements.
8. `structuredDataExtractor.ts` — Safe JSON-LD (`JSON.parse` only), OpenGraph, Twitter Card, table-to-JSON, and Microdata parser.
9. `websiteNavigationEngine.ts` — Approval-gated non-sensitive form previews, sensitive field blocking, and download quarantine/approval.
10. `websiteProjectManager.ts` — Managed website inventories (routes, components, assets), pre-edit backups, diffing, rollback, and checksummed package exports.
11. `websiteCreationEngine.ts` — Integrates Phase 26 templates & validation and Phase 27 automated validation plus responsive/accessibility auditing.
12. `websiteDeploymentPlanner.ts` — Deployment preflight planner with explicit `NO_REAL_DEPLOYMENT_ADAPTER` honesty and single-use deployment approvals.
13. `websiteChangeMonitor.ts` — Live page content-hash and file-map delta monitoring.
14. `webEvidenceManager.ts` — Bridges Phase 35 evidence cross-checking and Phase 19 Cross-Modal Knowledge Index / Knowledge Graph persistence.
15. `webIntelligenceOrchestrator.ts` — Central coordinator enforcing 21-agent `UNIVERSAL_AGENT_ROSTER` isolation and HULK emergency stop.
