# Project Blueprint Format (Phase 26)

Before any file is written to disk, `ProjectBlueprintBuilder` outputs a structured `ProjectBlueprint`:

```json
{
  "blueprintId": "bp_...",
  "templateId": "web-dashboard",
  "templateVersion": "1.0.0",
  "specification": {
    "name": "ops-dashboard",
    "type": "dashboard",
    "category": "web",
    "language": "typescript",
    "framework": "react",
    "buildTool": "vite",
    "features": ["responsive-ui", "dark-theme"],
    "database": null,
    "target": "local-development"
  },
  "directories": ["src", "tests"],
  "files": [],
  "dependencies": [],
  "modules": [],
  "configurationFiles": [],
  "testPlan": [],
  "buildRequirements": [],
  "knownLimitations": [],
  "approved": false
}
```

Live generation requires `approved: true` and `dryRun: false`.
