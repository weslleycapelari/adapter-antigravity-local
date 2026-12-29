/**
 * @fileoverview Orchestrator mode helpers for Google Antigravity (`agy` CLI).
 * Handles Orchestrator model detection, per-role planner/executor `--settings` JSON
 * generation and merging, and combobox option lists for Paperclip's config schema.
 *
 * @copyright Antigravity Adapter Contributors
 * @license MIT
 */

import type { ConfigFieldOption } from "@paperclipai/adapter-utils";
import type { AntigravityModelDefinition } from "../types.js";

const ORCHESTRATOR_MODEL_RE = /(?:^|[-_/])orchestrator(?:$|[-_/])/i;

/**
 * Curated fallback options for the Orchestrator planner role when live model discovery
 * is unavailable. Matches documented Antigravity Orchestrator planner families.
 */
export const DEFAULT_ORCHESTRATOR_PLANNER_OPTIONS: ConfigFieldOption[] = [
  { value: "", label: "Default (CLI default)" },
  { value: "gemini-4-neon-xhigh", label: "Gemini Neon (XHigh)", group: "Gemini Neon" },
  { value: "gemini-4-neon-high", label: "Gemini Neon (High)", group: "Gemini Neon" },
  { value: "gemini-4-neon-medium", label: "Gemini Neon (Medium)", group: "Gemini Neon" },
  { value: "gemini-4-neon-low", label: "Gemini Neon (Low)", group: "Gemini Neon" },
  { value: "gemini-4-carbon-high", label: "Gemini Carbon (High)", group: "Gemini Carbon" },
  { value: "gemini-4-carbon-medium", label: "Gemini Carbon (Medium)", group: "Gemini Carbon" },
  { value: "gemini-4-carbon-low", label: "Gemini Carbon (Low)", group: "Gemini Carbon" },
  { value: "gemini-4-argon-high", label: "Gemini Argon (High)", group: "Gemini Argon" },
  { value: "claude-opus-5-5-high", label: "Claude Opus 5.5 (High)", group: "Claude" },
  { value: "claude-opus-5-5-medium", label: "Claude Opus 5.5 (Medium)", group: "Claude" },
  { value: "claude-opus-5-5-low", label: "Claude Opus 5.5 (Low)", group: "Claude" },
];

/**
 * Curated fallback options for the Orchestrator executor role when live model discovery
 * is unavailable. Matches documented Antigravity Orchestrator executor families.
 */
export const DEFAULT_ORCHESTRATOR_EXECUTOR_OPTIONS: ConfigFieldOption[] = [
  { value: "", label: "Default (CLI default)" },
  { value: "gemini-helium-high", label: "Gemini Helium (High)", group: "Gemini Helium" },
  { value: "gemini-helium-xhigh", label: "Gemini Helium (XHigh)", group: "Gemini Helium" },
  { value: "gemini-helium-medium", label: "Gemini Helium (Medium)", group: "Gemini Helium" },
  { value: "gemini-helium-low", label: "Gemini Helium (Low)", group: "Gemini Helium" },
  { value: "gemini-4-hydrogen-high", label: "Gemini Hydrogen (High)", group: "Gemini Hydrogen" },
  { value: "gemini-4-hydrogen-xhigh", label: "Gemini Hydrogen (XHigh)", group: "Gemini Hydrogen" },
  { value: "gemini-4-hydrogen-medium", label: "Gemini Hydrogen (Medium)", group: "Gemini Hydrogen" },
  { value: "gemini-4-hydrogen-low", label: "Gemini Hydrogen (Low)", group: "Gemini Hydrogen" },
  { value: "gemini-4-neon-high", label: "Gemini Neon (High)", group: "Gemini Neon" },
  { value: "gemini-4-neon-medium", label: "Gemini Neon (Medium)", group: "Gemini Neon" },
  { value: "gemini-4-neon-low", label: "Gemini Neon (Low)", group: "Gemini Neon" },
  { value: "claude-sonnet-5-5-high", label: "Claude Sonnet 5.5 (High)", group: "Claude" },
  { value: "claude-sonnet-5-5-medium", label: "Claude Sonnet 5.5 (Medium)", group: "Claude" },
  { value: "claude-sonnet-5-5-low", label: "Claude Sonnet 5.5 (Low)", group: "Claude" },
];

/**
 * Returns true if the given Antigravity model ID represents an Orchestrator preset
 * (e.g., `gemini-pro-orchestrator`, `gemini-pro-orchestrator-neon`, `gemini-pro-orchestrator-argon`).
 *
 * Antigravity CLI rejects `--effort` on Orchestrator models because effort is configured per
 * role (planner/executor) via `--settings '{"orchestrator":{"planner":...,"executor":...}}'`.
 */
export function isAntigravityOrchestratorModel(model: unknown): boolean {
  if (typeof model !== "string") return false;
  const trimmed = model.trim();
  if (!trimmed) return false;
  return ORCHESTRATOR_MODEL_RE.test(trimmed);
}

export interface OrchestratorRolePayload {
  planner?: string;
  executor?: string;
}

export interface OrchestratorSettingsPayload {
  orchestrator: OrchestratorRolePayload;
}

/**
 * Builds the `{"orchestrator": {...}}` JSON object expected by `agy --settings`,
 * or returns null when neither planner nor executor is configured.
 */
export function buildOrchestratorSettingsPayload(
  planner?: string,
  executor?: string,
): OrchestratorSettingsPayload | null {
  const cleanPlanner = typeof planner === "string" ? planner.trim() : "";
  const cleanExecutor = typeof executor === "string" ? executor.trim() : "";
  if (!cleanPlanner && !cleanExecutor) return null;

  const orchestrator: OrchestratorRolePayload = {};
  if (cleanPlanner) orchestrator.planner = cleanPlanner;
  if (cleanExecutor) orchestrator.executor = cleanExecutor;
  return { orchestrator };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface ApplyOrchestratorSettingsResult {
  args: string[];
  applied: boolean;
  planner?: string;
  executor?: string;
}

/**
 * Injects or merges `--settings '{"orchestrator":{...}}'` into CLI extraArgs for Orchestrator
 * sessions.
 *
 * Behavior when `extraArgs` already contains `--settings`:
 * - If the existing value is an inline JSON object (starts with `{`), merges the configured
 *   `planner` and `executor` fields without overwriting explicit orchestrator fields already
 *   supplied in `extraArgs`, and preserves all unrelated settings keys.
 * - If the existing value is a file path or unparseable JSON, leaves `extraArgs` untouched to
 *   avoid overriding or corrupting user-supplied settings files.
 */
export function applyOrchestratorSettingsArgs(
  extraArgs: string[],
  planner?: string,
  executor?: string,
): ApplyOrchestratorSettingsResult {
  const payload = buildOrchestratorSettingsPayload(planner, executor);
  if (!payload) {
    return { args: [...extraArgs], applied: false };
  }

  const nextArgs = [...extraArgs];

  for (let i = 0; i < nextArgs.length; i++) {
    const arg = nextArgs[i];
    let rawValue: string | null = null;
    let inlineEquals = false;

    if (arg === "--settings") {
      rawValue = nextArgs[i + 1] ?? null;
    } else if (arg.startsWith("--settings=")) {
      rawValue = arg.slice("--settings=".length);
      inlineEquals = true;
    } else {
      continue;
    }

    if (!rawValue || !rawValue.trim().startsWith("{")) {
      // User passed a settings file path or non-object value; leave extraArgs intact.
      return { args: nextArgs, applied: false };
    }

    try {
      const parsed: unknown = JSON.parse(rawValue);
      if (!isPlainObject(parsed)) {
        return { args: nextArgs, applied: false };
      }
      const existingOrchestrator = isPlainObject(parsed.orchestrator) ? parsed.orchestrator : {};
      const mergedOrchestrator: Record<string, unknown> = {
        ...payload.orchestrator,
        ...existingOrchestrator,
      };
      const mergedSettings: Record<string, unknown> = {
        ...parsed,
        orchestrator: mergedOrchestrator,
      };
      const serialized = JSON.stringify(mergedSettings);
      if (inlineEquals) {
        nextArgs[i] = `--settings=${serialized}`;
      } else {
        nextArgs[i + 1] = serialized;
      }
      return {
        args: nextArgs,
        applied: true,
        ...(typeof mergedOrchestrator.planner === "string" && mergedOrchestrator.planner
          ? { planner: mergedOrchestrator.planner }
          : {}),
        ...(typeof mergedOrchestrator.executor === "string" && mergedOrchestrator.executor
          ? { executor: mergedOrchestrator.executor }
          : {}),
      };
    } catch {
      return { args: nextArgs, applied: false };
    }
  }

  nextArgs.push("--settings", JSON.stringify(payload));
  return {
    args: nextArgs,
    applied: true,
    ...(payload.orchestrator.planner ? { planner: payload.orchestrator.planner } : {}),
    ...(payload.orchestrator.executor ? { executor: payload.orchestrator.executor } : {}),
  };
}

function rolePriority(id: string, role: "planner" | "executor"): number {
  const lower = id.toLowerCase();
  if (role === "planner") {
    if (lower.includes("neon")) return 0;
    if (lower.includes("carbon")) return 1;
    if (lower.includes("argon")) return 2;
    if (lower.includes("opus")) return 3;
    return 99;
  }
  if (lower.includes("helium")) return 0;
  if (lower.includes("hydrogen")) return 1;
  if (lower.includes("sonnet")) return 2;
  if (lower.includes("neon")) return 3;
  return 99;
}

/**
 * Builds combobox options for `orchestratorPlanner` or `orchestratorExecutor`.
 * Uses live discovered models when available, placing role-recommended families first and
 * excluding `inherit` and `orchestrator` presets. Falls back to curated defaults otherwise.
 */
export function buildOrchestratorRoleOptions(
  role: "planner" | "executor",
  discoveredModels?: AntigravityModelDefinition[],
): ConfigFieldOption[] {
  const eligible = (discoveredModels ?? []).filter(
    (m) =>
      m &&
      typeof m.id === "string" &&
      m.id.trim().length > 0 &&
      m.id !== "inherit" &&
      !isAntigravityOrchestratorModel(m.id),
  );

  if (eligible.length === 0) {
    return role === "planner"
      ? [...DEFAULT_ORCHESTRATOR_PLANNER_OPTIONS]
      : [...DEFAULT_ORCHESTRATOR_EXECUTOR_OPTIONS];
  }

  const deduped: Array<{ model: AntigravityModelDefinition; priority: number; index: number }> = [];
  const seen = new Set<string>();

  for (const model of eligible) {
    if (seen.has(model.id)) continue;
    seen.add(model.id);
    deduped.push({
      model,
      priority: rolePriority(model.id, role),
      index: deduped.length,
    });
  }

  deduped.sort((a, b) => a.priority - b.priority || a.index - b.index);

  const options: ConfigFieldOption[] = deduped.map(({ model, priority }) => ({
    value: model.id,
    label: model.label || model.id,
    group: priority < 99 ? "Recommended" : "Other models",
  }));

  return [{ value: "", label: "Default (CLI default)" }, ...options];
}
