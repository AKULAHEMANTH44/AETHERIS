import type { AgentExecutionContext, AgentExecutionResult } from '../core/types';
import { runOracleAgent } from './oracle';
import { runVisionAgent } from './vision';
import { runStrategistAgent } from './strategist';
import { runBuilderAgent } from './builder';
import { runMemoryAgent } from './memoryAgent';
import { runAutomatorAgent } from './automator';
import { runSentinelAgent } from './sentinel';
import { runCoordinatorAgent } from './coordinator';
import {
  runAtlasAgent,
  runBannerAgent,
  runDrStrangeAgent,
  runFridayAgent,
  runGeckoAgent,
  runHeraldAgent,
  runHerculesAgent,
  runHulkAgent,
  runJeromeAgent,
  runPepperAgent,
  runSpectreAgent,
  runSteveAgent,
  runStrangeAgent,
  runThorAgent,
  runZeusAgent,
} from './specialists';
import { LEGACY_AGENT_ALIASES } from './registry';

/**
 * Routes all 21 built-in agents AND custom user-created agents strictly to real,
 * implemented local deterministic handlers.
 */
export async function executeAgentCapability(
  ctx: AgentExecutionContext
): Promise<AgentExecutionResult> {
  const { agent, step } = ctx;
  const resolvedId = LEGACY_AGENT_ALIASES[agent.id] ?? agent.id;

  if (agent.isBuiltin) {
    switch (resolvedId) {
      case 'jarvis':
        return runCoordinatorAgent(ctx);
      case 'friday':
        return runFridayAgent(ctx);
      case 'oracle':
        return step.capability === 'memory_store' || step.capability === 'memory_retrieve' || step.capability === 'provenance_audit'
          ? runMemoryAgent(ctx)
          : runOracleAgent(ctx);
      case 'gecko':
        return runGeckoAgent(ctx);
      case 'athena':
        return runStrategistAgent(ctx);
      case 'zeus':
        return step.capability === 'infra_orchestration'
          ? runZeusAgent(ctx)
          : runAutomatorAgent(ctx);
      case 'strange':
        return runStrangeAgent(ctx);
      case 'steve':
        return runSteveAgent(ctx);
      case 'herald':
        return runHeraldAgent(ctx);
      case 'veronica':
        return runBuilderAgent(ctx);
      case 'vision':
        return runVisionAgent(ctx);
      case 'banner':
        return runBannerAgent(ctx);
      case 'ultron':
        return runSentinelAgent(ctx);
      case 'pepper':
        return runPepperAgent(ctx);
      case 'thor':
        return runThorAgent();
      case 'atlas':
        return runAtlasAgent(ctx);
      case 'hercules':
        return runHerculesAgent(ctx);
      case 'dr_strange':
        return runDrStrangeAgent(ctx);
      case 'spectre':
        return runSpectreAgent();
      case 'jerome':
        return runJeromeAgent(ctx);
      case 'hulk':
        return runHulkAgent();
    }
  }

  // Custom user-created agent capability routing
  switch (step.capability) {
    case 'knowledge_search':
    case 'document_summary':
    case 'relation_extraction':
      return runOracleAgent(ctx);
    case 'image_analysis':
    case 'pattern_detection':
      return runVisionAgent(ctx);
    case 'task_planning':
    case 'dependency_analysis':
    case 'approach_evaluation':
      return runStrategistAgent(ctx);
    case 'code_analysis':
    case 'template_generation':
    case 'structure_check':
      return runBuilderAgent(ctx);
    case 'memory_store':
    case 'memory_retrieve':
    case 'provenance_audit':
      return runMemoryAgent(ctx);
    case 'workflow_execute':
    case 'sequence_control':
      return runAutomatorAgent(ctx);
    case 'health_check':
    case 'permission_validate':
    case 'audit_record':
      return runSentinelAgent(ctx);
    case 'task_dispatch':
    case 'result_synthesis':
      return runCoordinatorAgent(ctx);
    case 'daily_planning':
      return runFridayAgent(ctx);
    case 'env_diagnostics':
      return runGeckoAgent(ctx);
    case 'infra_orchestration':
      return runZeusAgent(ctx);
    case 'logic_evaluation':
      return runStrangeAgent(ctx);
    case 'ops_monitoring':
      return runSteveAgent(ctx);
    case 'notification_manage':
      return runHeraldAgent(ctx);
    case 'math_computation':
    case 'statistical_analysis':
      return runBannerAgent(ctx);
    case 'project_admin':
      return runPepperAgent(ctx);
    case 'performance_monitor':
      return runThorAgent();
    case 'graph_management':
      return runAtlasAgent(ctx);
    case 'batch_computation':
      return runHerculesAgent(ctx);
    case 'scenario_simulation':
      return runDrStrangeAgent(ctx);
    case 'event_monitoring':
      return runSpectreAgent();
    case 'media_management':
      return runJeromeAgent(ctx);
    case 'emergency_recovery':
      return runHulkAgent();
  }
}
