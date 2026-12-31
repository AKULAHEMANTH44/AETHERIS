# Workflow Security (Phase 34)

## Defense-in-Depth Controls
- **Dry-Run by Default:** `workflowOrchestrator.runWorkflow` defaults `dryRun` strictly to `true`; live execution requires explicit opt-in.
- **Default-Deny Permissions:** Every node checks Phase 33 `authorizePrincipalAction` against `callerPrincipalId`, `node.action`, and `node.resource`.
- **Single-Use Bound Approvals:** Nodes with `requiresApproval: true` consume a short-lived token via `approvalDelegation.consumeApproval` bound to principal, action, resource, and policy version. Expired, mismatched, or replayed tokens are blocked immediately.
- **External & Irreversible Action Warnings:** Requests mentioning actions such as sending email, publishing live, purchasing, deleting all data, wiping disk, bypassing CAPTCHA/MFA, or committing/pushing are elevated to `critical` risk and require manual approval.
- **Secret Redaction & Output Caps:** All node outputs are sliced to `maxOutputBytes` and scrubbed via `redactSensitiveText` before entering node outputs, checkpoints, artifacts, or exported manifests.
- **Artifact Integrity:** Every artifact stores a deterministic checksum computed via `computeBackupChecksum` and can be verified with `workflowArtifactManager.verifyIntegrity`.
- **HULK Emergency Stop:** Triggering emergency stop from Workflow Centre or `workflowOrchestrator.triggerEmergencyStop` invokes Phase 33 `identityOrchestrator.triggerEmergencyRevocation`, revokes active sessions, blocks consequential actions, and cancels pending workflow batches immediately.

## Platform Validation Caveat
Automated verification in this environment runs on Linux (Node.js v22, Python 3.11). Native Windows UI Automation (UIA) execution paths remain unvalidated on Windows hosts and report `UNSUPPORTED` when unavailable.
