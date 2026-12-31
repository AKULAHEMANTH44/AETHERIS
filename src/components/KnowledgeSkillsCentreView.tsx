/**
 * Aetheris Phase 42 — Knowledge & Skills Centre HUD Tab View.
 * 100% deterministic local knowledge acquisition, fact extraction, learning planning, and skill development.
 */

import React, { useState } from 'react';
import { knowledgeAcquisitionOrchestrator } from '../core/knowledgeacquisition/knowledgeAcquisitionOrchestrator';
import { skillVersionManager } from '../core/knowledgeacquisition/skillVersionManager';
import { approvalDelegation } from '../core/identity/approvalDelegation';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import type { ExtractedFact, ProceduralSkill, KnowledgeEntity } from '../core/knowledgeacquisition/knowledgeAcquisitionEngine';

export function KnowledgeSkillsCentreView() {
  const [inputText, setInputText] = useState<string>(
    '# Aetheris Operational Procedure\n' +
    'TargetSystem: Local Preview Server\n' +
    'Timeout is 150 ms\n' +
    'Vite is defined as a fast local web build bundler\n' +
    'WebPlatform requires NodeEngine\n' +
    'Step 1: Ingest documentation and verify checksums\n' +
    'Step 2: Run deterministic static analysis and tests\n' +
    'Step 3: Build distribution bundles and record baseline\n'
  );
  const [docTitle, setDocTitle] = useState<string>('Operational Procedure Specification');
  const [facts, setFacts] = useState<ExtractedFact[]>(knowledgeAcquisitionOrchestrator.listFacts());
  const [entities, setEntities] = useState<KnowledgeEntity[]>(knowledgeAcquisitionOrchestrator.listEntities());
  const [skills, setSkills] = useState<ProceduralSkill[]>(knowledgeAcquisitionOrchestrator.listSkills());
  const [activeTab, setActiveTab] = useState<'intake' | 'facts' | 'skills' | 'evaluation'>('intake');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [hulkStopped, setHulkStopped] = useState<boolean>(knowledgeAcquisitionOrchestrator.isEmergencyStopped());
  const [learningObjective, setLearningObjective] = useState<string>('Automate Local Build & Verification');
  const [learningPlan, setLearningPlan] = useState<any>(null);
  const [selectedFact, setSelectedFact] = useState<ExtractedFact | null>(null);

  const handleIngest = async () => {
    const res = await knowledgeAcquisitionOrchestrator.ingestAndAnalyzeDocument({
      sourceId: `src_${Date.now().toString(36)}`,
      title: docTitle,
      rawText: inputText,
      format: 'md',
    });

    if (res.ok) {
      setFacts(knowledgeAcquisitionOrchestrator.listFacts());
      setEntities(knowledgeAcquisitionOrchestrator.listEntities());
      setStatusMsg(`Ingestion successful. Extracted ${res.facts.length} facts and resolved ${res.entities.length} entities.`);
    } else {
      setStatusMsg(`Ingestion failed: ${res.error}`);
    }
  };

  const handleCreateSkill = () => {
    if (facts.length === 0) {
      setStatusMsg('Please ingest a document with procedure steps first.');
      return;
    }

    const res = knowledgeAcquisitionOrchestrator.createAndRegisterProceduralSkill({
      skillId: `skill_${Date.now().toString(36)}`,
      name: 'Deterministic Build & Verify Skill',
      description: 'Executes verified multi-step build and verification pipeline.',
      procedureFacts: facts,
      permissionScopes: ['build', 'test'],
    });

    setSkills(knowledgeAcquisitionOrchestrator.listSkills());
    setStatusMsg(`Skill created (Disabled by default): ${res.skill.name}. Validation: ${res.validation.ok ? 'PASSED' : 'FAILED'}`);
  };

  const handleToggleSkill = (skillId: string, currentEnabled: boolean) => {
    skillVersionManager.setEnabled(skillId, !currentEnabled);
    setSkills(knowledgeAcquisitionOrchestrator.listSkills());
    setStatusMsg(`Skill ${skillId} set to ${!currentEnabled ? 'ENABLED' : 'DISABLED'}`);
  };

  const handleExecuteSkill = (skillId: string) => {
    const approval = approvalDelegation.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'integration.execute',
      resource: `skill:${skillId}`,
    });

    const res = knowledgeAcquisitionOrchestrator.executeSkill({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      skillId,
      approvalId: approval.approvalId,
    });

    setStatusMsg(res.ok ? res.stdout || 'Skill executed successfully.' : `Execution blocked: ${res.stderr}`);
  };

  const handlePlanLearning = () => {
    const res = knowledgeAcquisitionOrchestrator.getGapAnalysisAndPlan(learningObjective);
    setLearningPlan(res.plan);
    setStatusMsg(`Generated learning plan with ${res.plan.orderedActivities.length} activities to resolve ${res.gaps.length} gaps.`);
  };

  const handleToggleHulk = () => {
    const next = !hulkStopped;
    knowledgeAcquisitionOrchestrator.setEmergencyStop(next, LOCAL_OWNER_PRINCIPAL_ID);
    setHulkStopped(next);
    setStatusMsg(next ? 'HULK Emergency Stop Engaged.' : 'HULK Emergency Stop Released.');
  };

  const metrics = knowledgeAcquisitionOrchestrator.getEvaluationMetrics();

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8 bg-slate-50 dark:bg-slate-950 min-h-screen text-slate-900 dark:text-slate-100">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Knowledge Acquisition & Skills Centre</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Deterministic document ingestion, fact and relationship extraction, learning planning, and procedural skill compilation.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleToggleHulk}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              hulkStopped
                ? 'bg-rose-600 text-white animate-pulse'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300'
            }`}
          >
            {hulkStopped ? 'HULK ENGAGED (STOPPED)' : 'Engage HULK Stop'}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {(['intake', 'facts', 'skills', 'evaluation'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors uppercase ${
              activeTab === tab
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-sm text-blue-800 dark:text-blue-300">
          {statusMsg}
        </div>
      )}

      {/* Tab 1: Intake & Learning Planner */}
      {activeTab === 'intake' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-lg font-semibold tracking-tight">Document Intake & Fact Extraction</h2>
            <div>
              <label className="text-xs font-medium text-slate-500 uppercase">Document Title</label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-500 uppercase">Markdown / Raw Text Content</label>
              <textarea
                rows={9}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
            <button
              onClick={handleIngest}
              disabled={hulkStopped}
              className="w-full py-2.5 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors shadow-sm"
            >
              Ingest & Extract Facts Deterministically
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-lg font-semibold tracking-tight">Deterministic Learning Planner</h2>
            <div>
              <label className="text-xs font-medium text-slate-500 uppercase">Learning Objective</label>
              <input
                type="text"
                value={learningObjective}
                onChange={(e) => setLearningObjective(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
            <button
              onClick={handlePlanLearning}
              className="py-2 px-4 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 transition-colors"
            >
              Analyze Knowledge Gaps & Generate Plan
            </button>

            {learningPlan && (
              <div className="space-y-3 mt-4 text-xs">
                <div className="font-semibold text-slate-700 dark:text-slate-300">
                  Plan ID: <span className="font-mono text-slate-500">{learningPlan.planId}</span>
                </div>
                <div className="space-y-1">
                  <div className="font-medium text-slate-500">Ordered Activities:</div>
                  {learningPlan.orderedActivities.map((act: any) => (
                    <div key={act.step} className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800">
                      <span className="font-bold mr-2">Step {act.step}:</span>
                      <span>{act.activityName}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Facts & Entities */}
      {activeTab === 'facts' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-lg font-semibold tracking-tight">Extracted Facts ({facts.length})</h2>
            {facts.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No facts extracted yet.</p>
            ) : (
              <div className="space-y-2 max-h-[500px] overflow-y-auto">
                {facts.map((fact) => (
                  <div
                    key={fact.factId}
                    onClick={() => setSelectedFact(fact)}
                    className={`p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                      selectedFact?.factId === fact.factId
                        ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                      <span>{fact.sourceLocation}</span>
                      <span className="text-indigo-600 dark:text-indigo-400 uppercase font-semibold">{fact.confidenceClassification}</span>
                    </div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200 mt-1">
                      {fact.subject} <span className="text-slate-400 font-normal">[{fact.predicate}]</span> {fact.objectValue}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-lg font-semibold tracking-tight">Fact Evidence Inspector</h2>
            {selectedFact ? (
              <div className="text-xs space-y-3">
                <div>
                  <span className="font-semibold text-slate-500 uppercase">Fact ID</span>
                  <div className="font-mono text-slate-700 dark:text-slate-300 mt-0.5">{selectedFact.factId}</div>
                </div>
                <div>
                  <span className="font-semibold text-slate-500 uppercase">Source ID</span>
                  <div className="font-mono text-slate-700 dark:text-slate-300 mt-0.5">{selectedFact.sourceId}</div>
                </div>
                <div>
                  <span className="font-semibold text-slate-500 uppercase">Source Checksum</span>
                  <div className="font-mono text-slate-700 dark:text-slate-300 mt-0.5 truncate">{selectedFact.sourceChecksum}</div>
                </div>
                <div>
                  <span className="font-semibold text-slate-500 uppercase">Extraction Method</span>
                  <div className="font-mono text-slate-700 dark:text-slate-300 mt-0.5">{selectedFact.extractionMethod}</div>
                </div>
                <div>
                  <span className="font-semibold text-slate-500 uppercase">Verification Status</span>
                  <div className="font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 uppercase">{selectedFact.verificationStatus}</div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-8 text-center">Select a fact to inspect provenance.</p>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Skills Library */}
      {activeTab === 'skills' && (
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">Procedural Skill Library ({skills.length})</h2>
            <button
              onClick={handleCreateSkill}
              className="py-2 px-4 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
            >
              Compile Procedural Skill from Facts
            </button>
          </div>

          {skills.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No procedural skills compiled yet.</p>
          ) : (
            <div className="space-y-4">
              {skills.map((s) => (
                <div key={s.skillId} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold">{s.name}</h3>
                      <p className="text-xs text-slate-500">{s.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold rounded uppercase ${
                          s.enabled
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {s.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                      <button
                        onClick={() => handleToggleSkill(s.skillId, s.enabled)}
                        className="py-1 px-3 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100"
                      >
                        {s.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        onClick={() => handleExecuteSkill(s.skillId)}
                        disabled={!s.enabled || hulkStopped}
                        className="py-1 px-3 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded disabled:opacity-40"
                      >
                        Execute with Approval
                      </button>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                    <div>Ordered Steps: {s.orderedOperations.length}</div>
                    <div>Required Scopes: {s.permissionScopes.join(', ')}</div>
                    <div>Rollback Strategy: {s.rollbackStrategy}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Evaluation */}
      {activeTab === 'evaluation' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-center">
            <span className="text-xs text-slate-500 uppercase">Total Facts</span>
            <div className="text-2xl font-bold mt-1 tabular-nums">{metrics.totalFactsMeasured}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-center">
            <span className="text-xs text-slate-500 uppercase">Evidence Completeness</span>
            <div className="text-2xl font-bold mt-1 tabular-nums">{metrics.evidenceCompletenessPercent}%</div>
          </div>
          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-center">
            <span className="text-xs text-slate-500 uppercase">Contradictions</span>
            <div className="text-2xl font-bold mt-1 tabular-nums">{metrics.activeContradictionsCount}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-center">
            <span className="text-xs text-slate-500 uppercase">Graph Integrity</span>
            <div className="text-2xl font-bold mt-1 tabular-nums">{metrics.graphIntegrityScore}%</div>
          </div>
        </div>
      )}
    </div>
  );
}
