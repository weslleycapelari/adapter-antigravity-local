/**
 * @fileoverview Unit test suite for Orchestrator model detection, --settings JSON generation/merging,
 * and declarative Paperclip config schema generation.
 *
 * @copyright Antigravity Adapter Contributors
 * @license MIT
 */

import { describe, expect, it, vi } from "vitest";
import { createServerAdapter } from "../../src/index.js";
import {
  applyOrchestratorSettingsArgs,
  buildOrchestratorRoleOptions,
  buildOrchestratorSettingsPayload,
  createConfigSchemaProvider,
  getConfigSchema,
  isAntigravityOrchestratorModel,
} from "../../src/server/index.js";

describe("Orchestrator helpers", () => {
  it("detects Antigravity Orchestrator model variants accurately", () => {
    expect(isAntigravityOrchestratorModel("gemini-pro-orchestrator")).toBe(true);
    expect(isAntigravityOrchestratorModel("gemini-pro-orchestrator-neon")).toBe(true);
    expect(isAntigravityOrchestratorModel("gemini-pro-orchestrator-argon")).toBe(true);
    expect(isAntigravityOrchestratorModel("gemini-pro-orchestrator-g1-pro")).toBe(true);
    expect(isAntigravityOrchestratorModel("  GEMINI-PRO-ORCHESTRATOR-NEON  ")).toBe(true);

    expect(isAntigravityOrchestratorModel("gemini-4-neon-xhigh")).toBe(false);
    expect(isAntigravityOrchestratorModel("gemini-helium-high")).toBe(false);
    expect(isAntigravityOrchestratorModel("claude-opus-5-5-high")).toBe(false);
    expect(isAntigravityOrchestratorModel("inherit")).toBe(false);
    expect(isAntigravityOrchestratorModel("")).toBe(false);
    expect(isAntigravityOrchestratorModel(undefined)).toBe(false);
  });

  it("builds orchestrator settings payloads only when at least one role is set", () => {
    expect(buildOrchestratorSettingsPayload("", "")).toBeNull();
    expect(buildOrchestratorSettingsPayload("   ", undefined)).toBeNull();

    expect(buildOrchestratorSettingsPayload("gemini-4-neon-xhigh")).toEqual({
      orchestrator: { planner: "gemini-4-neon-xhigh" },
    });

    expect(buildOrchestratorSettingsPayload("", " gemini-helium-high ")).toEqual({
      orchestrator: { executor: "gemini-helium-high" },
    });

    expect(
      buildOrchestratorSettingsPayload("gemini-4-neon-xhigh", "gemini-helium-high"),
    ).toEqual({
      orchestrator: {
        planner: "gemini-4-neon-xhigh",
        executor: "gemini-helium-high",
      },
    });
  });

  it("appends --settings JSON when extraArgs does not supply one", () => {
    const res = applyOrchestratorSettingsArgs(
      ["--sandbox"],
      "gemini-4-neon-xhigh",
      "gemini-helium-high",
    );

    expect(res.applied).toBe(true);
    expect(res.planner).toBe("gemini-4-neon-xhigh");
    expect(res.executor).toBe("gemini-helium-high");
    expect(res.args).toEqual([
      "--sandbox",
      "--settings",
      JSON.stringify({
        orchestrator: {
          planner: "gemini-4-neon-xhigh",
          executor: "gemini-helium-high",
        },
      }),
    ]);
  });

  it("merges orchestrator roles into an existing inline JSON --settings without clobbering unrelated keys or explicit overrides", () => {
    const existing = JSON.stringify({
      showThinking: true,
      orchestrator: { executor: "gemini-4-hydrogen-high" },
    });

    const res = applyOrchestratorSettingsArgs(
      ["--settings", existing],
      "gemini-4-neon-xhigh",
      "gemini-helium-high",
    );

    expect(res.applied).toBe(true);
    expect(res.planner).toBe("gemini-4-neon-xhigh");
    expect(res.executor).toBe("gemini-4-hydrogen-high");
    expect(res.args[0]).toBe("--settings");
    expect(JSON.parse(res.args[1]!)).toEqual({
      showThinking: true,
      orchestrator: {
        planner: "gemini-4-neon-xhigh",
        executor: "gemini-4-hydrogen-high",
      },
    });
  });

  it("supports merging into --settings=<json> inline equals syntax", () => {
    const res = applyOrchestratorSettingsArgs(
      ['--settings={"showThinking":true}'],
      "gemini-4-neon-xhigh",
    );

    expect(res.applied).toBe(true);
    expect(res.args).toHaveLength(1);
    expect(res.args[0]!.startsWith("--settings=")).toBe(true);
    expect(JSON.parse(res.args[0]!.slice("--settings=".length))).toEqual({
      showThinking: true,
      orchestrator: {
        planner: "gemini-4-neon-xhigh",
      },
    });
  });

  it("leaves file-based --settings arguments untouched", () => {
    const res = applyOrchestratorSettingsArgs(
      ["--settings", "./custom-settings.json"],
      "gemini-4-neon-xhigh",
    );

    expect(res.applied).toBe(false);
    expect(res.args).toEqual(["--settings", "./custom-settings.json"]);
  });
});

describe("Config schema & Paperclip server adapter wiring", () => {
  it("exposes getConfigSchema on createServerAdapter with orchestrator combobox fields", async () => {
    const adapter = createServerAdapter();
    expect(typeof adapter.getConfigSchema).toBe("function");

    const schema = await adapter.getConfigSchema?.();
    expect(schema).toBeDefined();
    const keys = schema!.fields.map((f) => f.key);
    expect(keys).toContain("command");
    expect(keys).toContain("dangerouslySkipPermissions");
    expect(keys).toContain("effort");
    expect(keys).toContain("orchestratorPlanner");
    expect(keys).toContain("orchestratorExecutor");
    expect(keys).toContain("accountProfile");

    const plannerField = schema!.fields.find((f) => f.key === "orchestratorPlanner");
    expect(plannerField?.type).toBe("combobox");
    expect(plannerField?.options?.some((o) => o.value === "gemini-4-neon-xhigh")).toBe(true);

    const executorField = schema!.fields.find((f) => f.key === "orchestratorExecutor");
    expect(executorField?.type).toBe("combobox");
    expect(executorField?.options?.some((o) => o.value === "gemini-helium-high")).toBe(true);
  });

  it("hydrates combobox options from live discovered models while excluding inherit and orchestrator presets", async () => {
    const listModels = vi.fn(async () => [
      { id: "inherit", label: "Auto (Inherit)" },
      { id: "gemini-pro-orchestrator-neon", label: "Orchestrator (Neon)" },
      { id: "gemini-4-neon-xhigh", label: "Gemini Neon (XHigh)" },
      { id: "gemini-helium-high", label: "Gemini Helium (High)" },
      { id: "claude-opus-5-5-high", label: "Claude Opus 5.5 (High)" },
    ]);

    const provider = createConfigSchemaProvider(listModels);
    const schema = await provider();
    expect(listModels).toHaveBeenCalledTimes(1);

    const plannerOptions = schema.fields.find((f) => f.key === "orchestratorPlanner")?.options ?? [];
    const plannerValues = plannerOptions.map((o) => o.value);
    expect(plannerValues[0]).toBe("");
    expect(plannerValues).toContain("gemini-4-neon-xhigh");
    expect(plannerValues).toContain("claude-opus-5-5-high");
    expect(plannerValues).not.toContain("inherit");
    expect(plannerValues).not.toContain("gemini-pro-orchestrator-neon");

    const executorOptions = buildOrchestratorRoleOptions("executor", await listModels());
    expect(executorOptions[0]?.value).toBe("");
    expect(executorOptions[1]?.value).toBe("gemini-helium-high");
  });

  it("falls back cleanly to curated defaults when dynamic model discovery fails", async () => {
    const provider = createConfigSchemaProvider(async () => {
      throw new Error("CLI unavailable");
    });

    const schema = await provider();
    const syncSchema = getConfigSchema();
    expect(schema).toEqual(syncSchema);
  });
});
