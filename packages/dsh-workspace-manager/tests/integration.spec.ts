import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Context } from "@deepseek-ai/cordis";
import { LocalFileSystem } from "@deepseek-ai/dsh-fs-local";
import type { Agent, ModelSelection } from "@deepseek-ai/dsh-agent";
import {
  createUserMessage,
  type ToolCallId,
  type UserMessage,
} from "@deepseek-ai/dsh-llm";
import { apply, WorkspaceDirectoriesProvider } from "../src/index.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { testTempDir } from "../../test-temp.ts";
import { canonicalizePath } from "../src/host/services/WorkspaceDirectoriesService.ts";
import type {
  ToolDispatchExecution,
  ToolExecutionToken,
} from "@deepseek-ai/dsh-tools";

describe("WorkspaceDirectoriesProvider (dsh-workspace-manager) integration", () => {
  const testRoot = testTempDir();

  beforeEach(() => {
    vi.stubEnv("DSH_HOME", join(testRoot, "profile"));
    return () => { vi.unstubAllEnvs(); };
  });

  const mainDir = canonicalizePath(join(testRoot, "main"));
  const subDir = canonicalizePath(join(testRoot, "sub"));
  mkdirSync(mainDir, { recursive: true });
  mkdirSync(subDir, { recursive: true });

  it("registers the named service once through the standard plugin entry", async () => {
    const ctx = new Context();
    await ctx.plugin(apply);

    expect(ctx["dsh-workspace-manager"].list().length).toBeGreaterThanOrEqual(1);
  });

  it("mounts with zero configuration and provides default values", async () => {
    const ctx = new Context();
    // No config passed: all defaults should be enabled
    await ctx.plugin(WorkspaceDirectoriesProvider);

    const addirService = ctx['dsh-workspace-manager'];
    expect(Boolean(addirService)).toBe(true);

    const list = addirService.list();
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list[0]?.alias).toBe("primary");
  });

  it("mounts with custom config and injects service", async () => {
    const ctx = new Context();
    await ctx.plugin(WorkspaceDirectoriesProvider, {
      defaultDirectories: [
        { path: subDir, alias: "sub", description: "Sub module" },
      ],
      enableTools: false,
      enableContextInjection: true,
    });

    const addirService = ctx['dsh-workspace-manager'];
    expect(Boolean(addirService)).toBe(true);
    const list = addirService.list();
    expect(list.length).toBeGreaterThanOrEqual(2);

    const sub = addirService.get("sub");
    expect(sub).toBeDefined();
    expect(sub?.path).toBe(subDir);
  });

  it("injects once per turn and again when the directory fingerprint changes", async () => {
    const ctx = new Context();
    await ctx.plugin(WorkspaceDirectoriesProvider, {
      defaultDirectories: [{ path: subDir, alias: "sub-service" }],
      enableTools: false,
      enableContextInjection: true,
    });

    const mockAgent = {
      id: "test-agent-session",
      session: {
        id: "test-agent-session",
        header: { cwd: mainDir },
      },
    } as Agent;
    const originalMessages: UserMessage[] = [
      createUserMessage({
        content: [{ type: "text", text: "Hello" }],
        source: { kind: "user" },
      }),
    ];
    const modelSelection: ModelSelection = {
      provider: "test-provider",
      model: "test-model",
    };

    const result = await ctx.waterfall(
      "agent/pre-step",
      {
        agent: mockAgent,
        messages: originalMessages,
        turn: 1,
        step: 1,
        signal: new AbortController().signal,
        modelSelection,
      },
      async () => ({ kind: "enter", messages: originalMessages }),
    );

    expect(result.kind).toBe("enter");
    if (result.kind === "enter") {
      expect(result.messages.length).toBe(2);
      const contextMsg = result.messages[0];
      expect(contextMsg).toBeDefined();
      if (contextMsg !== undefined) {
        expect(contextMsg.source.kind).toBe("workspace-directories");
        const contentBlock = contextMsg.content[0];
        expect(contentBlock?.type).toBe("text");
        if (contentBlock?.type === "text") {
          expect(contentBlock.text).toContain("# Active Workspace Directories");
          expect(contentBlock.text.split("[sub-service]")).toHaveLength(2);
          expect(contentBlock.text.split("[primary]")).toHaveLength(2);
          expect(contentBlock.text.split(`\`${mainDir}\``)).toHaveLength(2);
          expect(contentBlock.text.split(`\`${subDir}\``)).toHaveLength(2);
        }
      }
    }

    const sameTurn = await ctx.waterfall(
      "agent/pre-step",
      {
        agent: mockAgent,
        messages: originalMessages,
        turn: 1,
        step: 2,
        signal: new AbortController().signal,
        modelSelection,
      },
      async () => ({ kind: "enter", messages: originalMessages }),
    );
    expect(sameTurn.kind).toBe("enter");
    if (sameTurn.kind === "enter") expect(sameTurn.messages).toEqual(originalMessages);

    const nextTurn = await ctx.waterfall(
      "agent/pre-step",
      {
        agent: mockAgent,
        messages: originalMessages,
        turn: 2,
        step: 1,
        signal: new AbortController().signal,
        modelSelection,
      },
      async () => ({ kind: "enter", messages: originalMessages }),
    );
    expect(nextTurn.kind).toBe("enter");
    if (nextTurn.kind === "enter") expect(nextTurn.messages.length).toBe(2);
  });

  it("delegates permitted tool calls and disposes tool registrations", async () => {
    const ctx = new Context();
    onTestFinished(() => ctx.fiber.dispose());
    const disposeTool = vi.fn();
    const register = vi.fn(() => disposeTool);
    ctx.provide("tools", { register });
    await ctx.plugin(LocalFileSystem, { cwd: mainDir }).await();
    const plugin = ctx.plugin(WorkspaceDirectoriesProvider, {
      defaultDirectories: [{ path: subDir, alias: "readonly", readOnly: true }],
      enableContextInjection: false,
    });
    await plugin.await();
    expect(register).toHaveBeenCalledTimes(3);
    const execution: ToolDispatchExecution = {
      callId: "test-call" as ToolCallId,
      rootCallId: "test-call" as ToolCallId,
      token: Symbol("execution") as ToolExecutionToken,
      name: "read",
      arguments: { path: join(subDir, "file.txt") },
      signal: new AbortController().signal,
    };
    const result = {
      isError: false as const,
      value: "read result",
      content: [],
    };
    const next = vi.fn(async () => result);
    expect(await ctx.waterfall("tools/execute", execution, next)).toEqual(
      result,
    );
    expect(next).toHaveBeenCalledOnce();
    next.mockClear();
    await expect(
      ctx.waterfall("tools/execute", { ...execution, name: "write" }, next),
    ).rejects.toThrow("read-only");
    expect(next).not.toHaveBeenCalled();
    await plugin.dispose();
    expect(disposeTool).toHaveBeenCalledTimes(3);
  });
});
