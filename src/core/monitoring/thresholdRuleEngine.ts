/**
 * Aetheris Phase 46 — Threshold Rule Engine.
 * Evaluates deterministic versioned rules. Rules cannot grant their own permissions.
 */

import type { MonitoringRule, NormalizedMonitoringEvent } from './monitoringEngine';

export interface RuleMatchResult {
  rule: MonitoringRule;
  matched: boolean;
  reason: string;
}

export class ThresholdRuleEngine {
  private rules = new Map<string, MonitoringRule>();

  registerRule(rule: MonitoringRule): void {
    this.rules.set(rule.ruleId, { ...rule });
  }

  evaluateEvent(event: NormalizedMonitoringEvent, now = Date.now()): RuleMatchResult[] {
    const matches: RuleMatchResult[] = [];
    for (const rule of this.rules.values()) {
      if (!rule.enabled) continue;
      if (rule.expiresAt && now >= rule.expiresAt) continue;
      if (rule.targetId && rule.targetId !== event.targetId) continue;
      if (rule.category && rule.category !== event.sourceCategory) continue;

      let matched = false;
      let reason = '';

      if (rule.conditionType === 'file_change' && event.eventType.startsWith('file_')) {
        matched = true;
        reason = `File change event "${event.eventType}" matched rule ${rule.ruleId}@${rule.version}.`;
      } else if (
        (rule.conditionType === 'numeric_threshold' || rule.conditionType === 'response_time') &&
        typeof event.observedValue === 'number' &&
        typeof rule.thresholdValue === 'number'
      ) {
        const v = event.observedValue;
        const t = rule.thresholdValue;
        if (rule.operator === 'gt') matched = v > t;
        else if (rule.operator === 'gte') matched = v >= t;
        else if (rule.operator === 'lt') matched = v < t;
        else if (rule.operator === 'lte') matched = v <= t;
        else if (rule.operator === 'eq') matched = v === t;
        else if (rule.operator === 'neq') matched = v !== t;
        if (matched) reason = `Observed value ${v} ${rule.operator} ${t}.`;
      } else if (rule.conditionType === 'http_status' && rule.thresholdValue !== undefined) {
        matched = event.observedValue === rule.thresholdValue;
        if (matched) reason = `HTTP status ${String(event.observedValue)} matched ${String(rule.thresholdValue)}.`;
      }

      if (matched) {
        matches.push({ rule: { ...rule }, matched: true, reason });
      }
    }
    return matches;
  }

  listRules(): MonitoringRule[] {
    return Array.from(this.rules.values()).map((r) => ({ ...r }));
  }

  clear(): void {
    this.rules.clear();
  }
}

export const thresholdRuleEngine = new ThresholdRuleEngine();
