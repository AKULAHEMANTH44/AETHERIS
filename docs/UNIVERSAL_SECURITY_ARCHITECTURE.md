# Universal Security Architecture (Phase 32)

## Overview
Phase 32 introduces a unified defensive security layer under `src/core/security/` that reuses existing Phase 1–31 infrastructure (`src/core/security.ts`, `desktop-bridge/securityPolicy.ts`, `src/core/runtime/environmentManager.ts`, `src/core/runtime/runtimeLogger.ts`, `src/core/browser/browserSecurity.ts`, and `src/core/quality/qualityOrchestrator.ts`) without duplicating permission managers, audit databases, or agent registries.

## Permanent Guarantees
- Zero LLMs, zero Ollama, zero external AI APIs, zero cloud inference, and zero Kaggle runtime dependencies.
- 100% deterministic local rules and offline-capable execution.
- All 21 existing agents preserved, with 11 designated agents integrated for security coordination and emergency stop.

## Modules
- `securityPolicyEngine.ts` — Central policy registry, versioning, conflict detection, default-deny enforcement.
- `securityAuditEngine.ts` — Rule-based architecture & route audit.
- `inputTrustEngine.ts` — Input validation, Unicode normalization, schema/path/URL validation, untrusted-content tagging.
- `secretProtection.ts` — Secret detection, masking, log/export redaction, env profile auditing, buffer zeroing.
- `networkSecurityMonitor.ts` — Loopback-by-default endpoint monitoring for Aetheris-controlled services.
- `filesystemSecurityMonitor.ts` — Authorized root confinement, traversal & symlink-escape detection.
- `processSecurityMonitor.ts` — Managed process profile verification (executable, args, cwd, restarts).
- `interactionSecurity.ts` — Browser/desktop permissions, anti-bypass, sensitive fields, untrusted page isolation.
- `securityEventEngine.ts` — Deduplicated, correlated, bounded local event store with redacted export.
- `securityResponseEngine.ts` — Reversible auto-responses, approval-gated remediation, HULK emergency stop.
- `securityPostureEngine.ts` — 10-category evidence-based posture report.

## Windows Setup Notes
Run the companion Desktop Bridge locally on Windows bound to `127.0.0.1` only. Grant only required workspace directories and capabilities, and verify Windows-specific ACLs, symlink behavior, and firewall prompts directly on a Windows machine.
