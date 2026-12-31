# Task & Schedule Management (Aetheris Phase 45)

## Task Management (`taskManagementEngine.ts`)
- Workspace-isolated tasks with priority, due dates, dependencies, categories, tags, milestones, progress, completion evidence, recurrence validation (`none` | `daily` | `weekly` | `monthly`), and history.
- Tasks cannot be completed before upstream dependencies reach `completed`.

## Schedule & Reminder Management (`scheduleManagementEngine.ts`, `reminderManagementEngine.ts`)
- Validates IANA timezones via `Intl.DateTimeFormat`.
- Detects overlapping event conflicts deterministically and supports JSON export.
- Reminder lifecycle honestly distinguishes `scheduled_local`, `delivered`, `acknowledged`, and `missed_app_closed`. No persistent closed-app background daemon is claimed.
