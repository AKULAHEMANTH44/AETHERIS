# Aetheris — Knowledge Acquisition & Deterministic Learning Architecture (Phase 42)

## 1. Architectural Principles
Phase 42 implements the **Universal Knowledge Acquisition, Skill Development & Deterministic Learning Engine** for Aetheris.
- **Zero AI Inference / LLMs**: No LLM runtimes, Ollama, external AI APIs, or hosted inference services exist anywhere in the pipeline.
- **Purely Deterministic Processing**: Ingestion, document structural parsing, named entity resolution, relationship derivation, gap analysis, and procedural skill generation use strict deterministic algorithms.
- **Immutable Provenance**: Every extracted fact retains source identifiers, cryptographic checksums, exact line offsets, and extraction timestamps.
- **Human-Controlled Execution**: Newly compiled procedural skills are disabled by default and require explicit single-use user approvals to execute.

## 2. Subsystem Workflow
1. **Intake & Hashing (`knowledgeIntakeManager.ts`)**: Streams content up to bounded 5 MB buffers, calculates sha256 checksums, and records source metadata.
2. **Structural Document Parsing (`knowledgeDocumentAnalyzer.ts`)**: Inspects headings, code blocks, ordered lists, and section boundaries.
3. **Fact & Relation Extraction (`knowledgeFactExtractor.ts`)**: Extracts key-values, numeric measurements with units, definitions, dependencies, and ordered procedure steps.
4. **Entity Resolution (`knowledgeEntityResolver.ts`)**: Deduplicates entities, groups canonical names and aliases, and builds entity indexes.
5. **Relationship Graphing (`knowledgeRelationshipBuilder.ts`)**: Derives source-linked graph edges for cross-modal indexing.
6. **Confidence & Conflict Resolution (`knowledgeConfidenceEngine.ts`, `knowledgeConflictResolver.ts`)**: Detects contradictory statements and classifies confidence.
7. **Gap Analysis & Learning Planning (`knowledgeGapAnalyzer.ts`, `knowledgeLearningPlanner.ts`)**: Detects missing procedure steps and broken dependencies, compiling structured learning plans.
8. **Procedural Skill Compilation (`proceduralSkillBuilder.ts`)**: Converts multi-step procedures into structured skills with input schemas, preconditions, rollback strategies, and test fixtures.
9. **Skill Library & Permission Enforcement (`skillVersionManager.ts`, `skillPermissionManager.ts`)**: Enforces Phase 33 permissions, prevents privilege escalation, and executes dry-run validation.
10. **Orchestration (`knowledgeAcquisitionOrchestrator.ts`)**: Coordinates the pipeline across all 21 canonical agents with HULK emergency stop protection.
