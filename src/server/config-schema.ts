/**
 * @fileoverview Configuration schema generator defining UI form fields and defaults for Paperclip console.
 * Exposes options for binary path, auto-approvals, reasoning effort, Orchestrator planner/executor
 * overrides, and account pooling slots.
 *
 * @copyright Antigravity Adapter Contributors
 * @license MIT
 */

import type { AdapterConfigSchema } from "@paperclipai/adapter-utils";
import type { AntigravityModelDefinition } from "../types.js";
import { buildOrchestratorRoleOptions } from "./orchestrator.js";

/**
 * Builds the declarative configuration schema for the Antigravity Local adapter.
 * Used by Paperclip web UI to render agent configuration forms.
 *
 * @param discoveredModels - Optional live model catalog to hydrate Orchestrator combobox choices.
 * @returns AdapterConfigSchema describing configuration fields.
 */
export function getConfigSchema(discoveredModels?: AntigravityModelDefinition[]): AdapterConfigSchema {
  return {
    fields: [
      {
        key: "command",
        label: "Antigravity CLI command",
        type: "text",
        default: "agy",
        hint: "Path or command name for the Antigravity CLI executable (defaults to agy).",
      },
      {
        key: "dangerouslySkipPermissions",
        label: "Auto-approve tool permissions",
        type: "toggle",
        default: true,
        hint: "Passes --dangerously-skip-permissions to allow autonomous execution without terminal prompts.",
      },
      {
        key: "effort",
        label: "Reasoning effort",
        type: "select",
        default: "",
        options: [
          { value: "", label: "Default" },
          { value: "low", label: "Low" },
          { value: "medium", label: "Medium" },
          { value: "high", label: "High" },
          { value: "xhigh", label: "Extra High" },
          { value: "max", label: "Max" },
        ],
        hint: "Controls reasoning effort passed via --effort on standalone models (ignored for Orchestrator models, where effort is set per role).",
      },
      {
        key: "orchestratorPlanner",
        label: "Orchestrator planner model",
        type: "combobox",
        default: "",
        options: buildOrchestratorRoleOptions("planner", discoveredModels),
        hint: "Planner model ID or label for Orchestrator mode (e.g. gemini-4-neon-xhigh), passed via --settings. Applied only when an Orchestrator model is selected; leave empty for the CLI default.",
      },
      {
        key: "orchestratorExecutor",
        label: "Orchestrator executor model",
        type: "combobox",
        default: "",
        options: buildOrchestratorRoleOptions("executor", discoveredModels),
        hint: "Executor model ID or label for Orchestrator mode (e.g. gemini-helium-high), passed via --settings. Applied only when an Orchestrator model is selected; leave empty for the CLI default.",
      },
      {
        key: "accountProfile",
        label: "Account profile / pool slot",
        type: "text",
        hint: "Account identifier for rotation (e.g., account-1, account-2, account-3). Isolates token and quota.",
      },
    ],
  };
}

/**
 * Creates a `getConfigSchema` callback for `ServerAdapterModule` that optionally hydrates
 * Orchestrator planner/executor combobox options from a dynamic model discovery function,
 * falling back cleanly to curated defaults if discovery fails or returns no models.
 */
export function createConfigSchemaProvider(
  listModels?: () => Promise<AntigravityModelDefinition[]>,
): () => Promise<AdapterConfigSchema> {
  return async () => {
    if (!listModels) {
      return getConfigSchema();
    }
    try {
      const discovered = await listModels();
      return getConfigSchema(discovered);
    } catch {
      return getConfigSchema();
    }
  };
}
