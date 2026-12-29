/**
 * @fileoverview Integration test suite for the local Antigravity execution flow.
 * Mocks the process spawn APIs to assert modern stream-json CLI flags, model passing,
 * effort parameters, conversation resumption, and rate-limit rotation.
 *
 * @copyright Antigravity Adapter Contributors
 * @license MIT
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_INLINE_PROMPT_MAX_BYTES_POSIX,
  DEFAULT_INLINE_PROMPT_MAX_BYTES_WIN32,
  execute,
  formatStreamJsonUserPrompt,
  shouldUseStdinStreamPrompt,
} from "../../src/server/execute.js";

const {
  runAdapterExecutionTargetProcess,
  ensureAdapterExecutionTargetCommandResolvable,
  resolveAdapterExecutionTargetCommandForLogs,
} = vi.hoisted(() => ({
  runAdapterExecutionTargetProcess: vi.fn(async () => ({
    exitCode: 0,
    signal: null,
    timedOut: false,
    stdout: JSON.stringify({
      event: "result",
      result: {
        status: "SUCCESS",
        response: "Success response",
        conversation_id: "conv-123",
        usage: { input_tokens: 100, output_tokens: 25, cache_read_tokens: 10 },
      },
    }),
    stderr: "",
    pid: 123,
    startedAt: new Date().toISOString(),
  })),
  ensureAdapterExecutionTargetCommandResolvable: vi.fn(async () => undefined),
  resolveAdapterExecutionTargetCommandForLogs: vi.fn(async () => "/usr/local/bin/agy"),
}));

vi.mock("@paperclipai/adapter-utils/execution-target", async () => {
  const actual = await vi.importActual<typeof import("@paperclipai/adapter-utils/execution-target")>(
    "@paperclipai/adapter-utils/execution-target",
  );
  return {
    ...actual,
    runAdapterExecutionTargetProcess,
    ensureAdapterExecutionTargetCommandResolvable,
    resolveAdapterExecutionTargetCommandForLogs,
  };
});

vi.mock("@paperclipai/adapter-utils/server-utils", async () => {
  const actual = await vi.importActual<typeof import("@paperclipai/adapter-utils/server-utils")>(
    "@paperclipai/adapter-utils/server-utils",
  );
  return {
    ...actual,
    ensureAbsoluteDirectory: vi.fn(async () => undefined),
  };
});

describe("antigravity local execution", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("successfully invokes agy with -p, stream-json output format, and permission flags", async () => {
    const result = await execute({
      runId: "run-local-1",
      agent: {
        id: "agent-1",
        companyId: "company-1",
        name: "Antigravity CEO",
        adapterType: "antigravity_local",
        adapterConfig: {},
      },
      runtime: {
        sessionId: null,
        sessionParams: null,
        sessionDisplayId: null,
        taskKey: null,
      },
      config: {
        command: "agy",
      },
      context: {
        paperclipWorkspace: {
          cwd: "/home/user/workspace",
          source: "project_primary",
        },
      },
      onLog: async () => {},
    });

    expect(result.exitCode).toBe(0);
    expect(result.summary).toBe("Success response");
    expect(result.sessionId).toBe("conv-123");
    expect(runAdapterExecutionTargetProcess).toHaveBeenCalledTimes(1);

    const callArgs = runAdapterExecutionTargetProcess.mock.calls[0] as unknown as [
      string,
      unknown,
      string,
      string[],
    ];
    const cliArgs = callArgs[3];
    expect(cliArgs).toContain("-p");
    expect(cliArgs).toContain("--output-format");
    expect(cliArgs).toContain("stream-json");
    expect(cliArgs).toContain("--dangerously-skip-permissions");
  });

  it("passes --model and --effort flags when configured", async () => {
    await execute({
      runId: "run-local-2",
      agent: {
        id: "agent-1",
        companyId: "company-1",
        name: "Antigravity Worker",
        adapterType: "antigravity_local",
        adapterConfig: {},
      },
      runtime: {
        sessionId: null,
        sessionParams: null,
        sessionDisplayId: null,
        taskKey: null,
      },
      config: {
        command: "agy",
        model: "claude-opus-5-5-high",
        effort: "max",
      },
      context: {
        paperclipWorkspace: {
          cwd: "/home/user/workspace",
          source: "project_primary",
        },
      },
      onLog: async () => {},
    });

    const callArgs = runAdapterExecutionTargetProcess.mock.calls[0] as unknown as [
      string,
      unknown,
      string,
      string[],
    ];
    const cliArgs = callArgs[3];

    expect(cliArgs).toContain("--model");
    expect(cliArgs[cliArgs.indexOf("--model") + 1]).toBe("claude-opus-5-5-high");
    expect(cliArgs).toContain("--effort");
    expect(cliArgs[cliArgs.indexOf("--effort") + 1]).toBe("max");
  });

  it("resumes session with --conversation flag when valid sessionId is present", async () => {
    await execute({
      runId: "run-local-3",
      agent: {
        id: "agent-1",
        companyId: "company-1",
        name: "Antigravity Engineer",
        adapterType: "antigravity_local",
        adapterConfig: {},
      },
      runtime: {
        sessionId: "conv-existing-789",
        sessionParams: {
          sessionId: "conv-existing-789",
          cwd: "/home/user/workspace",
        },
        sessionDisplayId: "conv-existing-789",
        taskKey: null,
      },
      config: {
        command: "agy",
      },
      context: {
        paperclipWorkspace: {
          cwd: "/home/user/workspace",
          source: "project_primary",
        },
      },
      onLog: async () => {},
    });

    const callArgs = runAdapterExecutionTargetProcess.mock.calls[0] as unknown as [
      string,
      unknown,
      string,
      string[],
    ];
    const cliArgs = callArgs[3];

    expect(cliArgs).toContain("--conversation");
    expect(cliArgs[cliArgs.indexOf("--conversation") + 1]).toBe("conv-existing-789");
  });

  it("retries with a fresh session when conversation is unrecoverable", async () => {
    runAdapterExecutionTargetProcess
      .mockResolvedValueOnce({
        exitCode: 1,
        signal: null,
        timedOut: false,
        stdout: "",
        stderr: "Error: conversation not found",
        pid: 201,
        startedAt: new Date().toISOString(),
      })
      .mockResolvedValueOnce({
        exitCode: 0,
        signal: null,
        timedOut: false,
        stdout: JSON.stringify({
          event: "result",
          result: {
            status: "SUCCESS",
            response: "Recovered fresh conversation",
            conversation_id: "conv-fresh-999",
            usage: { input_tokens: 50, output_tokens: 20 },
          },
        }),
        stderr: "",
        pid: 202,
        startedAt: new Date().toISOString(),
      });

    const result = await execute({
      runId: "run-local-retry",
      agent: {
        id: "agent-1",
        companyId: "company-1",
        name: "Antigravity Worker",
        adapterType: "antigravity_local",
        adapterConfig: {},
      },
      runtime: {
        sessionId: "conv-expired-111",
        sessionParams: {
          sessionId: "conv-expired-111",
          cwd: "/home/user/workspace",
        },
        sessionDisplayId: "conv-expired-111",
        taskKey: null,
      },
      config: {
        command: "agy",
      },
      context: {
        paperclipWorkspace: {
          cwd: "/home/user/workspace",
          source: "project_primary",
        },
      },
      onLog: async () => {},
    });

    expect(runAdapterExecutionTargetProcess).toHaveBeenCalledTimes(2);
    expect(result.exitCode).toBe(0);
    expect(result.summary).toBe("Recovered fresh conversation");
    expect(result.sessionId).toBe("conv-fresh-999");
  });

  it("skips resuming session when saved cwd does not match current workspace cwd", async () => {
    const logs: string[] = [];
    const result = await execute({
      runId: "run-local-cwd-mismatch",
      agent: {
        id: "agent-1",
        companyId: "company-1",
        name: "Antigravity Worker",
        adapterType: "antigravity_local",
        adapterConfig: {},
      },
      runtime: {
        sessionId: "conv-other-cwd",
        sessionParams: {
          sessionId: "conv-other-cwd",
          cwd: "/different/directory",
        },
        sessionDisplayId: "conv-other-cwd",
        taskKey: null,
      },
      config: {
        command: "agy",
      },
      context: {
        paperclipWorkspace: {
          cwd: "/home/user/workspace",
          source: "project_primary",
        },
      },
      onLog: async (_stream, chunk) => {
        logs.push(chunk);
      },
    });

    expect(result.exitCode).toBe(0);
    expect(logs.join("")).toContain("and will not be resumed");

    const callArgs = runAdapterExecutionTargetProcess.mock.calls[0] as unknown as [
      string,
      unknown,
      string,
      string[],
    ];
    const cliArgs = callArgs[3];
    expect(cliArgs).not.toContain("--conversation");
  });

  it("dispatches usage checkpoints to onUsage hook during execution", async () => {
    const usageCheckpoints: unknown[] = [];
    runAdapterExecutionTargetProcess.mockImplementationOnce(async (_runId, _target, _command, _args, options) => {
      // Simulate stdout emission of stream-json chunks
      const stdoutChunk = `${JSON.stringify({
        event: "step_update",
        step_update: {
          usage: { input_tokens: 500, output_tokens: 200, cache_read_tokens: 100 },
        },
      })}\n`;
      await options.onLog("stdout", stdoutChunk);

      const finalChunk = `${JSON.stringify({
        event: "result",
        result: {
          status: "SUCCESS",
          response: "Finished",
          usage: { input_tokens: 500, output_tokens: 200, cache_read_tokens: 100 },
        },
      })}\n`;
      await options.onLog("stdout", finalChunk);

      return {
        exitCode: 0,
        signal: null,
        timedOut: false,
        stdout: stdoutChunk + finalChunk,
        stderr: "",
        pid: 300,
        startedAt: new Date().toISOString(),
      };
    });

    const result = await execute({
      runId: "run-local-usage-hook",
      agent: {
        id: "agent-1",
        companyId: "company-1",
        name: "Antigravity Worker",
        adapterType: "antigravity_local",
        adapterConfig: {},
      },
      runtime: {
        sessionId: null,
        sessionParams: null,
        sessionDisplayId: null,
        taskKey: null,
      },
      config: {
        command: "agy",
      },
      context: {
        paperclipWorkspace: {
          cwd: "/home/user/workspace",
          source: "project_primary",
        },
      },
      onLog: async () => {},
      onUsage: async (checkpoint) => {
        usageCheckpoints.push(checkpoint);
      },
    });

    expect(result.exitCode).toBe(0);
    expect(result.usage).toEqual({
      inputTokens: 500,
      outputTokens: 200,
      cachedInputTokens: 100,
    });
    expect(usageCheckpoints.length).toBeGreaterThan(0);
    expect(usageCheckpoints[0]).toMatchObject({
      usage: {
        inputTokens: 500,
        outputTokens: 200,
        cachedInputTokens: 100,
      },
      provider: "antigravity",
    });
  });

  it("streams oversized prompts via stdin (--input-format stream-json) instead of -p argv", async () => {
    const largeChunk = "Évaluation probatoire — « cognidamesh » synthèse multi-vagues\n".repeat(1200);
    expect(Buffer.byteLength(largeChunk, "utf8")).toBeGreaterThan(DEFAULT_INLINE_PROMPT_MAX_BYTES_POSIX);

    const metaEvents: Array<{ commandArgs?: string[]; commandNotes?: string[]; prompt?: string }> = [];

    const result = await execute({
      runId: "run-local-large-prompt",
      agent: {
        id: "agent-1",
        companyId: "company-1",
        name: "Antigravity CEO",
        adapterType: "antigravity_local",
        adapterConfig: {},
      },
      runtime: {
        sessionId: "conv-existing-large",
        sessionParams: {
          sessionId: "conv-existing-large",
          cwd: "/home/user/workspace",
        },
        sessionDisplayId: "conv-existing-large",
        taskKey: null,
      },
      config: {
        command: "agy",
        model: "gemini-4-argon-high",
        effort: "high",
        promptTemplate: largeChunk,
      },
      context: {
        paperclipWorkspace: {
          cwd: "/home/user/workspace",
          source: "project_primary",
        },
      },
      onLog: async () => {},
      onMeta: async (meta) => {
        metaEvents.push(meta as { commandArgs?: string[]; commandNotes?: string[]; prompt?: string });
      },
    });

    expect(result.exitCode).toBe(0);
    expect(runAdapterExecutionTargetProcess).toHaveBeenCalledTimes(1);

    const callArgs = runAdapterExecutionTargetProcess.mock.calls[0] as unknown as [
      string,
      unknown,
      string,
      string[],
      { stdin?: string },
    ];
    const cliArgs = callArgs[3];
    const spawnOpts = callArgs[4];

    expect(cliArgs).not.toContain("-p");
    expect(cliArgs.slice(0, 4)).toEqual([
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
    ]);
    expect(cliArgs).toContain("--dangerously-skip-permissions");
    expect(cliArgs).toContain("--conversation");
    expect(cliArgs[cliArgs.indexOf("--conversation") + 1]).toBe("conv-existing-large");
    expect(cliArgs).toContain("--model");
    expect(cliArgs[cliArgs.indexOf("--model") + 1]).toBe("gemini-4-argon-high");
    expect(cliArgs).toContain("--effort");
    expect(cliArgs[cliArgs.indexOf("--effort") + 1]).toBe("high");

    expect(typeof spawnOpts.stdin).toBe("string");
    expect(spawnOpts.stdin?.endsWith("\n")).toBe(true);
    const parsedStdin = JSON.parse(spawnOpts.stdin!.trim()) as {
      event: string;
      message: { content: string };
    };
    expect(parsedStdin.event).toBe("user");
    expect(parsedStdin.message.content).toContain("Évaluation probatoire");
    expect(parsedStdin.message.content).toBe(metaEvents[0]?.prompt);

    expect(metaEvents[0]?.commandNotes?.[0]).toContain("--input-format stream-json");
    expect(metaEvents[0]?.commandArgs).toEqual(cliArgs);
  });

  it("does not override explicit --input-format in extraArgs", async () => {
    const largeChunk = "x".repeat(DEFAULT_INLINE_PROMPT_MAX_BYTES_POSIX + 1024);

    await execute({
      runId: "run-local-explicit-input-format",
      agent: {
        id: "agent-1",
        companyId: "company-1",
        name: "Antigravity Worker",
        adapterType: "antigravity_local",
        adapterConfig: {},
      },
      runtime: {
        sessionId: null,
        sessionParams: null,
        sessionDisplayId: null,
        taskKey: null,
      },
      config: {
        command: "agy",
        promptTemplate: largeChunk,
        extraArgs: ["--input-format", "text"],
      },
      context: {
        paperclipWorkspace: {
          cwd: "/home/user/workspace",
          source: "project_primary",
        },
      },
      onLog: async () => {},
    });

    const callArgs = runAdapterExecutionTargetProcess.mock.calls[0] as unknown as [
      string,
      unknown,
      string,
      string[],
      { stdin?: string },
    ];
    const cliArgs = callArgs[3];
    const spawnOpts = callArgs[4];

    expect(cliArgs).toContain("-p");
    expect(cliArgs.filter((a) => a === "--input-format")).toHaveLength(1);
    expect(spawnOpts.stdin).toBeUndefined();
  });
});

describe("stdin stream-json prompt delivery helpers", () => {
  it("applies platform-specific UTF-8 byte thresholds for win32 and POSIX", () => {
    expect(
      shouldUseStdinStreamPrompt("a".repeat(DEFAULT_INLINE_PROMPT_MAX_BYTES_WIN32 - 1), [], "win32"),
    ).toBe(false);
    expect(
      shouldUseStdinStreamPrompt("a".repeat(DEFAULT_INLINE_PROMPT_MAX_BYTES_WIN32), [], "win32"),
    ).toBe(true);
    // Multibyte UTF-8: 2048 'é' chars = 4096 bytes >= 4 KiB even though string.length < 4096
    expect(shouldUseStdinStreamPrompt("é".repeat(DEFAULT_INLINE_PROMPT_MAX_BYTES_WIN32 / 2), [], "win32")).toBe(
      true,
    );

    expect(
      shouldUseStdinStreamPrompt("a".repeat(DEFAULT_INLINE_PROMPT_MAX_BYTES_POSIX - 1), [], "linux"),
    ).toBe(false);
    expect(
      shouldUseStdinStreamPrompt("a".repeat(DEFAULT_INLINE_PROMPT_MAX_BYTES_POSIX), [], "linux"),
    ).toBe(true);
    expect(
      shouldUseStdinStreamPrompt("a".repeat(DEFAULT_INLINE_PROMPT_MAX_BYTES_POSIX), [], "darwin"),
    ).toBe(true);
  });

  it("defers when extraArgs explicitly sets --input-format or a non-stream-json --output-format", () => {
    const big = "x".repeat(DEFAULT_INLINE_PROMPT_MAX_BYTES_POSIX + 100);
    expect(shouldUseStdinStreamPrompt(big, ["--input-format", "text"], "linux")).toBe(false);
    expect(shouldUseStdinStreamPrompt(big, ["--input-format=stream-json"], "linux")).toBe(false);
    expect(shouldUseStdinStreamPrompt(big, ["--output-format", "json"], "linux")).toBe(false);
    expect(shouldUseStdinStreamPrompt(big, ["--output-format=text"], "linux")).toBe(false);
    expect(shouldUseStdinStreamPrompt(big, ["--output-format", "stream-json"], "linux")).toBe(true);
  });

  it("encodes prompts as single-line NDJSON user messages terminated by a newline", () => {
    const raw = 'Line 1\nLine 2 with "quotes", \\backslash\\ and émoji 🚀';
    const encoded = formatStreamJsonUserPrompt(raw);
    expect(encoded.endsWith("\n")).toBe(true);
    expect(encoded.slice(0, -1)).not.toContain("\n");
    expect(JSON.parse(encoded)).toEqual({
      event: "user",
      message: { content: raw },
    });
  });
});
