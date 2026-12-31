# Aetheris Phase 29 — Communication Workflows

`src/core/browser/communicationWorkflow.ts` provides safe, transparent draft preparation for supported email and social communication websites.

## Core Rules

- **Draft-First**: Creates structured drafts with explicit recipient, subject (for email), and message body preview.
- **Separate Final Send Confirmation**: Sending any email or social message requires a distinct, single-use confirmation token generated after the preview step.
- **Anti-Spam & Rate Limiting**: Caps rapid draft creation to prevent mass messaging or unsolicited outreach.
- **Zero Credential Access**: Never reads passwords, authentication cookies, or private session tokens.
- **Direct Authentication**: Users sign in directly through their browser; Aetheris never bypasses MFA or platform restrictions.

## Platform Support Honesty

| Platform | Automation Status | Notes |
| --- | --- | --- |
| `email-web` | Supported (draft + confirmation) | Opens webmail, prepares drafts, enforces separate final send confirmation. |
| `generic-social` | Draft only + confirmation | Only inside user-selected conversations. |
| `instagram` | **Unsupported for auto-send** | Draft creation only; unrestricted Instagram DM automation is not promised. |
| `linkedin` | **Unsupported for auto-send** | Restricted by platform policy; local draft preparation only. |
| `x` | **Unsupported for auto-send** | Restricted by platform policy; local draft preparation only. |
