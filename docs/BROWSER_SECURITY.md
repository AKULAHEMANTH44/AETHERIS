# Aetheris Phase 29 — Browser Security & Privacy

Aetheris isolates every browser session and enforces strict permission boundaries so web automation cannot compromise the host computer, credentials, or user accounts.

## Core Protections (`src/core/browser/browserSecurity.ts`)

- **URL & Scheme Validation**: Blocks `javascript:`, `data:`, `vbscript:`, `chrome:`, `edge:`, `about:`, `blob:`, and `chrome-extension:`. Allows only `http:`, `https:`, and authorized workspace `file:` URLs.
- **Domain Policies & SSRF Protection**: Enforces optional allowlists/denylists and blocks private LAN addresses (`10.x`, `192.168.x`, `172.16-31.x`, `169.254.x`).
- **Session Isolation**: Native browsers launch with fresh temporary `--user-data-dir` / `-profile` folders and `--remote-debugging-address=127.0.0.1`. Personal cookies and passwords are never shared or extracted.
- **Sensitive Field & Credential Guards**: Detects passwords, OTP/MFA, tokens, credit cards, CVVs, and SSNs. Redacts bearer tokens, cookies, API keys, passwords, and private keys from logs and extracted text.
- **Anti-Bypass Enforcement**: Blocks requests attempting to bypass CAPTCHA, MFA/2FA, paywalls, anti-bot mechanisms, rate limits, or dump credentials/cookies.
- **Untrusted Content Isolation**: Every inspection result carries an explicit untrusted-content notice. Website scripts are never executed by `pageInspector.ts`.
- **Download Security**: Requires explicit approval, enforces authorized workspace destination confinement, blocks executable extensions (`.exe`, `.bat`, `.ps1`, `.msi`, `.sh`, etc.), enforces size caps, prevents duplicate overwrites, and never auto-executes files.
- **Emergency Stop (HULK)**: Engaging emergency stop locks `browserSecurity`, closes all live browser sessions, terminates spawned native browser processes, and removes temporary profile folders.
