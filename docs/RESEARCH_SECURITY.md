# Research Security Controls (Phase 35)

Phase 35 integrates Phase 32 defensive security (`browserSecurity`, `securityPolicyEngine`, `inputTrustEngine`) and Phase 33 access control (`authorizePrincipalAction`, `isAgentIsolated`, `identityAudit`):

1. **Untrusted Data Isolation:** All retrieved external pages and documents are tagged `trust: 'untrusted_external'`, `executable: false`, stripped of `<script>` elements, bidirectional Unicode overrides, and null bytes.
2. **Defensive Prompt-Injection Filtering:** Deterministic regex rules flag common injection instructions (`ignore previous instructions`, `override security policy`, `system prompt:`, `exfiltrate secrets`) without invoking any LLM.
3. **URL, Redirect & Access-Control Boundaries:** Enforces `browserSecurity.validateUrl` (HTTP/HTTPS only for remote URLs; rejects `javascript:`, `data:`, embedded credentials, private LAN SSRF IPs `10.x`/`192.168.x`/`172.16-31.x`/`169.254.x`), blocks unsafe redirects, respects `respectsRobots`, and refuses paywall/auth/CAPTCHA bypasses.
4. **File Type & Resource Caps:** Rejects executable extensions (`.exe`, `.bat`, `.sh`, `.ps1`, `.dll`, etc.), enforces `MAX_RESEARCH_SOURCE_BYTES` (256 KB/source), `MAX_COLLECTION_TOTAL_BYTES` (2 MB/session), `MAX_COLLECTION_SOURCES` (16), and DOCX archive expansion caps (`20x` ratio / 5 MB).
5. **Secret Redaction & Citation Integrity:** Runs `redactBrowserSecrets` across collected text, report Markdown, and JSON exports; verifies source checksums before marking any citation valid.
6. **Permission Checks & HULK Emergency Stop:** Every read invokes `authorizePrincipalAction`, and engaging HULK emergency stop halts collection, revokes sessions, and blocks further remote/local research immediately.
