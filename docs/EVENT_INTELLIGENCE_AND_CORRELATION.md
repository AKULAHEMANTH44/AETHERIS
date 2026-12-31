# Event Intelligence and Correlation

## Canonical Event Classifications
Every observation is deterministically assigned one of 8 evidence-backed classifications:
- `CONFIRMED_CHANGE` — verified creation, modification, deletion, or diff delta.
- `POSSIBLE_CHANGE` — non-empty observation without strong change markers.
- `HEALTH_DEGRADATION` — degraded latency, build failure, or test failure.
- `AVAILABILITY_FAILURE` — unreachable target, timeout, offline, or down status.
- `SECURITY_POLICY_VIOLATION` — traversal, SSRF, or security policy violation signal.
- `DUPLICATE_EVENT` — identical event checksum repeated within the dedupe window.
- `UNVERIFIED_SIGNAL` — statistical outlier from `anomalySignalEngine` (never treated as a confirmed incident without review).
- `INSUFFICIENT_EVIDENCE` — missing/null observation value or fewer than 4 baseline samples for anomaly analysis.

## Deduplication & Correlation
- **Deduplication:** `eventDeduplicationEngine` tracks canonical checksums (`targetId`, `eventType`, redacted `observedValue`, `previousValue`) within a 60s window and suppresses duplicate alerts.
- **Correlation:** `eventCorrelationEngine` groups non-duplicate events within a 120s window sharing `workspaceId` and `sourceCategory`, tracking participating `targetIds` and `eventIds`.
- **Priority Scoring:** `eventPriorityEngine` produces deterministic 0–100 scores weighted by severity, classification, confidence, and correlated event count. Duplicate events always score `0`.

## Deterministic Anomaly Detection
`anomalySignalEngine` computes sample mean, standard deviation, and z-score with a minimum of 4 baseline points. Outliers are explicitly tagged `UNVERIFIED_SIGNAL`.
