# Deterministic Skill Composition (Aetheris Phase 43)

Aetheris composes validated Phase 42 `ProceduralSkill` definitions into directed acyclic graphs (`SkillWorkflow`) without probabilistic inference or model calls.

## Composition Guarantees
- **Version Pinning:** Every step pins an explicit `pinnedVersion` (`skillId@version`). Unpinned or substituted versions are rejected.
- **Cycle Rejection:** `skillDependencyResolver` runs DFS cycle detection and Kahn's topological sort across explicit `dependsOn`, `step_output` bindings, and `step_output` conditions. Any cycle is rejected at composition time.
- **Safe Transforms:** Input bindings support only explicit deterministic transforms: `none`, `trim`, `lowercase`, `uppercase`, `to_string`, `to_number`, `prefix`, `suffix`, `json_stringify`.
- **Conditional Branching:** Steps may declare explicit predicates (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `contains`, `exists`, `truthy`). Non-matching steps record status `SKIPPED`.
- **Bounded Iteration:** Every step's `maxIterations` is strictly capped by `ResourceLimits.maxIterationsPerStep` (default 25) and `maxTotalIterations` (default 200).
- **Parallel-Safe Waves:** Side-effect-free steps sharing zero dependencies are grouped into parallel-safe waves; any step with `hasSideEffects: true` is placed in an isolated single-step wave.
