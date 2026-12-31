# Browser Security Model (Phase 38)

## Defense-in-Depth Boundaries
Phase 38 layers `browserSecurityEngine.ts` onto Phase 29 (`browserSecurity.ts`), Phase 32 (`securityGuard`, `securityPolicyEngine`), and Phase 33 (`capabilityAccessController`, `identityAudit`):

1. **SSRF & Private Network Blocking**:
   - Blocks RFC1918 private IPv4 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local / cloud metadata (`169.254.0.0/16`, `metadata.google.internal`), CGNAT (`100.64.0.0/10`), `0.0.0.0`, private IPv6 (`fc00::/7`, `fe80::/10`, `::ffff:*`), and obfuscated integer/hex/octal IP literals (`2130706433`, `0x7f000001`).
   - Blocks `javascript:`, `data:`, `vbscript:`, browser-internal URL schemes, and embedded `user:pass@` URL credentials.
2. **DNS & Redirect Chain Validation**:
   - `validateDnsResolution` checks resolved host IP addresses via a configurable DNS resolver hook to reject DNS rebinding attacks resolving to private or metadata ranges.
   - `fetchSafeUrl` disables automatic `fetch` redirect following (`redirect: 'manual'`), limits hops (`MAX_REDIRECT_HOPS = 5`), and re-validates every redirect `Location` target against SSRF + DNS rules before issuing the next request.
3. **Robots & Rate Limits**:
   - Honors `User-agent: *` and `User-agent: aetheris` `Disallow:` directives and enforces per-origin request spacing (`RATE_LIMIT_PER_DOMAIN_MS = 1000 ms`) as well as HTTP `429` compliance.
4. **Untrusted Content & Anti-Bypass**:
   - Never executes fetched website scripts (`<script>` and inline `on*=` handlers are stripped/neutralized).
   - Flags prompt-injection strings (`ignore previous instructions`, `override security`, `exfiltrate secrets`) and labels all extracted DOM text with `UNTRUSTED WEBSITE CONTENT`.
   - Never bypasses CAPTCHA, MFA, paywalls, or authentication walls.
5. **Forms, Downloads & HULK Emergency Stop**:
   - Password, token, cookie, and billing/payment fields are masked/blocked from form autofill.
   - Downloads require Phase 33 authorization, authorized workspace confinement, executable extension blocklists (`.exe`, `.ps1`, `.sh`, etc.), and single-use approvals with zero auto-execution.
   - `webIntelligenceOrchestrator.triggerEmergencyStop()` halts all browser sessions, fetches, inspections, forms, downloads, and website builds immediately.
