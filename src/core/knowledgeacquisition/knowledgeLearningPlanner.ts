/**
 * Aetheris Phase 42 — Deterministic Learning Planner.
 * Generates bounded learning plans to address knowledge gaps toward user objectives.
 */

import type { KnowledgeGap } from './knowledgeGapAnalyzer';

export interface LearningActivity {
  step: number;
  activityName: string;
  sourceTarget: string;
  method: 'extract_facts' | 'cross_reference' | 'validate_steps' | 'benchmark';
  verificationCriterion: string;
}

export interface LearningPlan {
  planId: string;
  objective: string;
  requiredSources: string[];
  prerequisites: string[];
  identifiedGaps: KnowledgeGap[];
  orderedActivities: LearningActivity[];
  validationCriteria: string[];
  completionEvidence: string[];
  unresolvedQuestions: string[];
  createdAt: number;
}

export class KnowledgeLearningPlanner {
  createPlan(objective: string, gaps: KnowledgeGap[], availableSources: string[]): LearningPlan {
    const activities: LearningActivity[] = [];
    const validationCriteria: string[] = [];

    gaps.forEach((gap, idx) => {
      activities.push({
        step: idx + 1,
        activityName: `Resolve ${gap.title}`,
        sourceTarget: availableSources[0] || 'workspace documentation',
        method: gap.category === 'incomplete_procedure' ? 'validate_steps' : 'extract_facts',
        verificationCriterion: `Verify resolution of ${gap.affectedEntityOrSubject} with source evidence.`,
      });
      validationCriteria.push(`Confirmed resolution for gap ${gap.gapId}`);
    });

    if (activities.length === 0) {
      activities.push({
        step: 1,
        activityName: `Ingest & verify core references for "${objective}"`,
        sourceTarget: availableSources[0] || 'workspace documentation',
        method: 'extract_facts',
        verificationCriterion: 'Extract at least one verified entity and relation.',
      });
      validationCriteria.push('Foundational knowledge indexed with valid checksums.');
    }

    return {
      planId: `lplan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      objective,
      requiredSources: [...availableSources],
      prerequisites: ['Phase 42 Knowledge Intake Engine initialized'],
      identifiedGaps: [...gaps],
      orderedActivities: activities,
      validationCriteria,
      completionEvidence: [],
      unresolvedQuestions: gaps.map((g) => g.description),
      createdAt: Date.now(),
    };
  }
}

export const knowledgeLearningPlanner = new KnowledgeLearningPlanner();
