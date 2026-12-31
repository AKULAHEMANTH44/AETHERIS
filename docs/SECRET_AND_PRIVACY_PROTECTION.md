# Secret & Privacy Protection (Phase 32)

`src/core/security/secretProtection.ts` consolidates Phase 28 `runtimeLogger` & `environmentManager` with Phase 29 `browserSecurity` controls.

## Capabilities
- Deterministic pattern detection for bearer tokens, credential assignments, private key headers, AWS-style keys, and GitHub-style tokens.
- Credential masking (`maskCredentialValue`) so raw values are never shown in the HUD.
- Sensitive form-field classification (passwords, OTP/MFA, cards, tokens, cookies).
- Log and JSON export redaction (`redactAllSecrets`).
- Environment profile auditing without returning raw secret values.
- Best-effort temporary buffer zeroing (`clearSensitiveBuffer`).

## Privacy Guarantees & Limits
- Aetheris never stores website passwords or authentication cookies.
- Pattern-based secret detection reduces accidental leaks but cannot guarantee detection of every secret or custom credential format.
