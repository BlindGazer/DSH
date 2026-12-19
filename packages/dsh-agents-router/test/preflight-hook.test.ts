import { randomUUID } from 'node:crypto';

import fs, { link as hardLink, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { LocalFileSystem } from '@deepseek-ai/dsh-fs-local';
import { WorkingDirectoryService } from '@deepseek-ai/dsh-working-directory';
import { assert, expect, test, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { discoverProject, renderRules, selectRules } from '../src/host/services/discovery.ts';
import { filterInstructionMessages, type InstructionMessage } from '../src/host/services/instructionRedirection.ts';
import type { PreflightExec } from '../src/host/services/preflight.ts';
import { createPreflightHook, type PreflightContext, PreflightTargets } from '../src/host/services/preflightHook.ts';
import type { PendingFeedback, RouterAgent, RouterMessage, RouterState } from '../src/host/services/sessionController.ts';
import {
    claimPendingFeedback,
    denyCalls,
    historyHasRule,
    readRouterState,
    refreshState,
    renderInstructionRoots,
    reportDiagnostics
} from '../src/host/services/sessionController.ts';
import { RouterStore } from '../src/host/services/store.ts';
import { RULE_CONTEXT } from '../src/shared/constants/index.ts';
import { DEFAULT_PROJECT_SETTINGS } from '../src/shared/index.ts';

type FilterInputMessage = InstructionMessage;

interface FilteredInstructionMessage extends FilterInputMessage {
    source: NonNullable<FilterInputMessage['source']> & {
        form: string;
        custom: string;
        changes: { action?: string; path?: string }[];
    };
}

function isFilteredInstructionMessage(message: FilterInputMessage | undefined): message is FilteredInstructionMessage {
    const source = message?.source;
    return Boolean(
        source &&
            'changes' in source &&
            Array.isArray(source.changes) &&
            'form' in source &&
            typeof source.form === 'string' &&
            'custom' in source &&
            typeof source.custom === 'string'
    );
}

function instructionText(message: FilterInputMessage | undefined): string | undefined {
    return message?.content?.find(
        (block): block is { type: string; text: string } => block.type === 'text' && typeof block.text === 'string'
    )?.text;
}

interface TestToolExecution extends PreflightExec {
    arguments: { file_path: string };
}

async function createHarness(options: { settings?: Record<string, boolean | string[]>; configText?: string | undefined } = {}) {
    const { settings = {} } = options;
    const configText = Object.hasOwn(options, 'configText') ? options.configText : '{"areas":{}}';
    const projectRoot = await mkdtemp(path.join(testTempDir(), `dsh-router-hook-${randomUUID()}-`));
    await mkdir(path.join(projectRoot, 'agents', 'dsh'), { recursive: true });
    await mkdir(path.join(projectRoot, 'agents', 'rules'), { recursive: true });
    await mkdir(path.join(projectRoot, '.cursor', 'rules'), { recursive: true });
    await mkdir(path.join(projectRoot, '.claude', 'rules'), { recursive: true });
    await mkdir(path.join(projectRoot, '.other', 'rules'), { recursive: true });
    if (configText !== undefined) await writeFile(path.join(projectRoot, 'agents', 'dsh', 'agents-router.json'), configText, 'utf8');
    await writeFile(path.join(projectRoot, 'AGENTS.md'), 'private root content', 'utf8');
    await writeFile(path.join(projectRoot, 'agents', 'AGENTS.md'), 'isolated root content', 'utf8');
    await writeFile(path.join(projectRoot, '.cursor', 'rules', 'example.mdc'), 'private cursor content', 'utf8');
    await writeFile(path.join(projectRoot, '.claude', 'rules', 'example.mdc'), 'private claude content', 'utf8');
    await writeFile(path.join(projectRoot, '.other', 'rules', 'unmapped.mdc'), 'private unmapped content', 'utf8');
    await writeFile(path.join(projectRoot, 'agents', 'rules', 'example.mdc'), 'isolated directory content', 'utf8');
    const projectSettings = { ...DEFAULT_PROJECT_SETTINGS, mainFile: 'router.md', ...settings };
    const initialSnapshot = await discoverProject(projectRoot, projectSettings);
    let initialRuleContext = renderRules(selectRules(initialSnapshot));
    const runtime = new Context();
    let cwd = projectRoot;
    runtime.provide('sessionProjections', {
        register: ({ key }: { key: string }) => ({ stateOf: () => (key === 'workingDirectory' ? cwd : null) })
    });
    await runtime.plugin(LocalFileSystem, { cwd }).await();
    await runtime.plugin(WorkingDirectoryService, { defaultDirectory: cwd }).await();
    let calls: readonly PreflightExec[] = [];
    const signal = new AbortController().signal;
    const agent = {
        ctx: runtime,
        inject() {},
        id: 'agent-test',
        status: 'idle',
        session: {
            id: 'session-test',
            header: { cwd: projectRoot },
            append(_type: string, event: { cwd: string }) {
                cwd = event.cwd;
            },
            deriveMessages: (): RouterMessage[] => [
                {
                    role: 'assistant',
                    content: calls.map(call => ({
                        type: 'tool-call',
                        id: call.callId,
                        name: call.name,
                        arguments: JSON.stringify(call.arguments)
                    }))
                },
                {
                    role: 'user',
                    content: [{ type: 'text', text: initialRuleContext }],
                    source: {
                        kind: 'runtime-context',
                        form: 'snapshot',
                        sections: [{ name: RULE_CONTEXT, text: initialRuleContext }]
                    }
                }
            ]
        },
        inbox: { nextTurn: [], nextStep: [] },
        runMaintenance: async action => action({ throwIfAborted() {} })
    } satisfies RouterAgent & { ctx: Context; inject(): void; session: { append(type: string, event: { cwd: string }): void } };
    const store = new RouterStore(path.join(projectRoot, '.dsh-test-home'));
    await store.saveProjectSettings(projectRoot, projectSettings);
    const ctx: PreflightContext = {
        agents: { list: () => [agent] },
        fs: runtime.fs,
        get execHosts() {
            return runtime.get('execHosts');
        },
        tools: { get: name => ({ name }) },
        workingDirectory: {
            get: () => cwd,
            ensure: (_agent, control) => {
                type Owner = Parameters<WorkingDirectoryService['ensure']>[0];
                const owner: Pick<Owner, 'ctx' | 'inject'> = agent;
                return runtime.workingDirectory.ensure(owner as Owner, control);
            }
        },
        scopedLogger: { warn() {}, error() {} },
        skills: { list: async () => [] }
    };
    const state: RouterState = {
        agent,
        sessionId: agent.session.id,
        projectRoot,
        settings: projectSettings,
        activePaths: [],
        areaText: '',
        snapshot: undefined,
        rules: [],
        text: '',
        source: 'test',
        blockedRoots: new Map<string, string>(),
        runtimeDiagnostics: new Map(),
        forceEmptyWorkset: false,
        invalidateSkills() {}
    };
    const states = new Map([[agent.id, state]]);
    const pendingFeedback = new Map<string, PendingFeedback>();
    const feedbackByStep = new WeakMap([[signal as object, pendingFeedback]]);
    const targets = new PreflightTargets();
    const hook = createPreflightHook<string>(ctx, store, states, feedbackByStep, targets);
    const run = async (
        name: string,
        filePath: string,
        activeHook: ReturnType<typeof createPreflightHook<string>> = hook,
        next?: () => string | Promise<string>,
        freezeArguments = false
    ) => {
        const toolArguments = { file_path: filePath };
        const execution: TestToolExecution = {
            callId: randomUUID(),
            name,
            arguments: freezeArguments ? Object.freeze(toolArguments) : toolArguments,
            agent,
            signal
        };
        calls = [execution];
        return activeHook(execution, next ? async () => next() : async () => readFile(execution.arguments.file_path, 'utf8'));
    };
    function batch(input: string, overrides: Partial<PreflightExec> = {}) {
        const read = { callId: 'first', name: 'read', arguments: { file_path: 'public.txt' }, agent, signal };
        const patch = { callId: 'last', name: 'apply_patch', arguments: Object.freeze({ input }), agent, signal, ...overrides };
        calls = [read, patch];
        return { read, patch };
    }
    return {
        projectRoot,
        state,
        ctx,
        store,
        hook,
        run,
        pendingFeedback,
        feedbackByStep,
        targets,
        setCalls(value: readonly PreflightExec[]) {
            calls = value;
        },
        runtime,
        batch,
        setDirectory(value: string) {
            cwd = value;
        },
        acceptRules() {
            initialRuleContext = state.text;
        },
        async dispose() {
            await runtime.fiber.dispose();
            await rm(projectRoot, { recursive: true, force: true });
        }
    };
}

test('reports missing SKILL.md once per directory and keeps the full path in the state API', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    const warn = vi.fn<(message: string) => void>();
    const ctx = { ...h.ctx, scopedLogger: { warn, error: vi.fn() } };
    const { state, projectRoot, store } = h;
    const message = 'missing SKILL.md; skill is ignored';
    const targets = ['agents/skills/first', 'agents/skills/second'];
    for (const target of targets) await mkdir(path.join(projectRoot, target), { recursive: true });
    const code = 'instruction-file-missing';
    const issues = targets.map(target => ({ code, target, message, key: `${code}:${target}:${message}` }));

    await refreshState(ctx, store, state);
    const response = await readRouterState(ctx, new RouterStore(store.home), new Map([[state.agent.id, state]]), state.sessionId);

    expect(state.snapshot?.skills).toEqual([]);
    expect(state.snapshot?.diagnostics).toStrictEqual(issues);
    assert.ok('diagnostics' in response);
    expect(response.diagnostics).toStrictEqual(
        issues.map(item => ({ ...item, level: 'warning', path: path.join(projectRoot, item.target) }))
    );
    expect((await store.loadSession(state.sessionId, projectRoot)).state.seenDiagnostics).toEqual(issues.map(item => item.key));
    expect(warn.mock.calls).toEqual(targets.map(target => [`agents-router: ${target}: ${message}`]));
});

test('keeps restored diagnostic keys and absolute sources out of warnings', async ({ onTestFinished }) => {
    const h = await createHarness({ settings: { redirectRootInstructionFiles: true }, configText: undefined });
    onTestFinished(h.dispose);
    const warn = vi.fn<(message: string) => void>();
    const ctx = { ...h.ctx, scopedLogger: { warn, error: vi.fn() } };
    const { state, projectRoot, store } = h;
    const config = 'agents/dsh/agents-router.json';
    const key = `instruction-redirection-config:${projectRoot}:${config}`;
    await store.updateSession(state.sessionId, projectRoot, session => ({ ...session, seenDiagnostics: [key] }));
    state.restoreWarning = 'session workset was missing; restored as an empty project workset';

    const response = await readRouterState(ctx, store, new Map([[state.agent.id, state]]), state.sessionId);
    const missing = await discoverProject(path.join(projectRoot, 'missing'));
    await reportDiagnostics(ctx, store, state, missing.diagnostics);

    assert.ok('diagnostics' in response);
    expect(response.diagnostics).toContainEqual({
        code: 'restore-warning',
        key: `restore-warning:${projectRoot}:${state.restoreWarning}`,
        path: projectRoot,
        message: state.restoreWarning
    });
    expect(response.diagnostics).toContainEqual(expect.objectContaining({ key, path: path.join(projectRoot, config) }));
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]?.[0]).toContain(state.restoreWarning);
    expect(warn.mock.calls[1]?.[0]).toBe('agents-router: project-root: ENOENT');
    for (const [line] of warn.mock.calls) {
        expect(line).not.toContain('undefined');
        expect(line).not.toContain(projectRoot);
    }
});

const movePatch = `*** Begin Patch
*** Add File: created
+added
*** Update File: edited
@@
-old
+new
*** Delete File: removed
*** Update File: source
*** Move to: guarded/last
@@
-old
+new
*** End Patch`;

async function guardedHarness() {
    const h = await createHarness();
    await writeFile(path.join(h.projectRoot, 'agents/rules/destination.md'), '---\npaths: ["guarded/**"]\n---\nReview move destination.');
    return h;
}

test('restores the working directory and stops both calls for a rule on the final move until replanned', async ({ onTestFinished }) => {
    const h = await guardedHarness();
    onTestFinished(h.dispose);
    h.setDirectory(path.join(h.projectRoot, 'missing-tree'));
    const next = vi.fn(async () => 'executed');
    const { read, patch } = h.batch(movePatch);
    const first = await h.hook(read, next);
    expect(first).toMatchObject({ kind: 'deny', reason: expect.stringMatching(/destination.md.*re-plan/) });
    expect(h.ctx.workingDirectory.get(h.state.agent.session)).toBe(h.projectRoot);
    expect(h.state.activePaths).toEqual(['public.txt', 'created', 'edited', 'removed', 'source', 'guarded/last']);
    expect(h.state.text).toContain('Review move destination.');
    expect(claimPendingFeedback(h.pendingFeedback, h.state.agent.id, read.callId)?.shouldDeliver).toBe(true);
    expect(await h.hook(Object.freeze(patch), next)).toEqual(first);
    expect(claimPendingFeedback(h.pendingFeedback, h.state.agent.id, patch.callId)?.shouldDeliver).toBe(false);
    expect(next).not.toHaveBeenCalled();
    h.acceptRules();
    expect(await h.hook(read, next)).toBe('executed');
    expect(await h.hook(patch, next)).toBe('executed');
    expect(next).toHaveBeenCalledTimes(2);
});

test.for([
    ['readFile', 'agents/rules/destination.md'],
    ['realpath', 'agents/rules/destination.md'],
    ['realpath', 'agents/router.md']
] as const)(
    'blocks the whole batch on %s failure for %s and checks the recovered rule before retry',
    async ([operation, target], { onTestFinished }) => {
        const h = await guardedHarness();
        onTestFinished(h.dispose);
        if (target === 'agents/router.md') await writeFile(path.join(h.projectRoot, target), 'Main project rule.');
        const { read, patch } = h.batch(movePatch);
        const next = vi.fn(async () => 'executed');
        const denied = (file: Parameters<typeof fs.readFile>[0]) => {
            if (file === path.join(h.projectRoot, target)) throw Object.assign(new Error('access denied'), { code: 'EACCES' });
        };
        const { readFile: originalRead, realpath } = fs;
        const spy =
            operation === 'readFile'
                ? vi.spyOn(fs, 'readFile').mockImplementation(async (file, options) => {
                      denied(file);
                      return originalRead(file, options);
                  })
                : vi.spyOn(fs, 'realpath').mockImplementation(async (file, options) => {
                      denied(file);
                      return realpath(file, options);
                  });
        // Именованные импорты должны видеть подмену только на время первого вызова пакета.
        syncBuiltinESMExports();
        const first = await h.hook(read, next).finally(() => {
            spy.mockRestore();
            syncBuiltinESMExports();
        });
        expect(h.state.snapshot?.diagnostics).toContainEqual(
            expect.objectContaining({ code: 'rule-read', target, message: 'access denied' })
        );
        expect(h.state.snapshot?.rulesComplete).toBe(false);
        expect(h.state.text).toContain('rule discovery is incomplete');
        expect(first).toMatchObject({ kind: 'deny', reason: expect.stringContaining('could not read all configured project rules') });
        expect(await h.hook(patch, next)).toEqual(first);
        expect(next).not.toHaveBeenCalled();

        const signal = new AbortController().signal;
        const retry = await h.hook({ ...read, signal }, next);
        expect(h.state.snapshot?.rulesComplete).toBe(true);
        expect(h.state.text).not.toContain('rule discovery is incomplete');
        expect(h.state.text).toContain('Review move destination.');
        expect(retry).toMatchObject({ kind: 'deny', reason: expect.stringMatching(/destination.md.*re-plan/) });
        expect(await h.hook({ ...patch, signal }, next)).toEqual(retry);
        expect(next).not.toHaveBeenCalled();
        h.acceptRules();
        const accepted = new AbortController().signal;
        expect(await h.hook({ ...read, signal: accepted }, next)).toBe('executed');
        expect(await h.hook({ ...patch, signal: accepted }, next)).toBe('executed');
        expect(next).toHaveBeenCalledTimes(2);
    }
);

test('keeps a rule parse error diagnostic even when the invalid field looks like an I/O error', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    const target = 'agents/rules/invalid.md';
    await writeFile(path.join(h.projectRoot, target), '---\nEACCES: true\n---\nInvalid rule');
    const { read, patch } = h.batch(movePatch);
    const next = vi.fn(async () => 'executed');
    expect(await h.hook(read, next)).toBe('executed');
    expect(await h.hook(patch, next)).toBe('executed');
    expect(h.state.snapshot?.rulesComplete).toBe(true);
    expect(h.state.snapshot?.diagnostics).toContainEqual(
        expect.objectContaining({ code: 'rule-file', target, message: expect.stringContaining('EACCES') })
    );
});

test.for(['read', 'read_image'])(
    'rechecks %s after approval before reading from a restored directory',
    async (name, { onTestFinished }) => {
        const h = await guardedHarness();
        onTestFinished(h.dispose);
        const cwd = path.join(h.projectRoot, 'temporary');
        await mkdir(cwd);
        h.setDirectory(cwd);
        const { read } = h.batch(movePatch);
        const exec = { ...read, name, arguments: { file_path: 'guarded/item.png' } };
        h.setCalls([exec]);
        const next = vi.fn(async () => 'ran');
        expect(await h.hook(exec, async () => 'ask')).toBe('ask');
        expect(await h.targets.dispatch(exec, next)).toBe('ran');
        h.setDirectory(path.join(cwd, 'gone'));
        await expect(h.targets.dispatch(exec, next)).rejects.toThrow(/changed.*re-plan/);
        expect(next).toHaveBeenCalledTimes(1);
    }
);

test('rejects a recovered write target at the actual RC1 intent, without affecting other calls', async ({ onTestFinished }) => {
    const h = await guardedHarness();
    onTestFinished(h.dispose);
    const cwd = path.join(h.projectRoot, 'temporary');
    await mkdir(cwd);
    h.setDirectory(cwd);
    const { patch, read } = h.batch(movePatch);
    const next = vi.fn(async () => 'allowed');
    expect(await h.hook(patch, async () => 'ask')).toBe('ask');
    const guard = h.targets.intent;
    const original = await h.runtime.fs.resolve('guarded/last', { cwd, signal: patch.signal });
    expect(await guard(original, patch, next)).toBe('allowed');
    h.setDirectory(path.join(cwd, 'missing'));
    const restored = await h.ctx.workingDirectory.ensure(h.state.agent, patch.signal);
    const target = await h.runtime.fs.resolve('guarded/last', { cwd: restored, signal: patch.signal });
    await expect(guard(target, patch, next)).rejects.toThrow(/changed.*re-plan/);
    expect(await guard(target, read, next)).toBe('allowed');
    expect(next).toHaveBeenCalledTimes(2);
});

test('a skipped sibling cannot deliver stale feedback on a later step', async ({ onTestFinished }) => {
    const h = await guardedHarness();
    onTestFinished(h.dispose);
    const { read, patch } = h.batch(movePatch);
    const next = vi.fn(async () => 'executed');
    vi.spyOn(h.ctx.tools, 'get').mockImplementationOnce(() => {
        throw new Error('ambiguous');
    });
    expect(await h.hook(read, next)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('cannot identify tool') });
    expect(h.pendingFeedback.size).toBe(2);
    const toolStep = { declarations: [{ name: 'read' }, { name: 'apply_patch' }] };
    h.setCalls([patch]);
    expect(await h.hook({ ...patch, toolStep }, next)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('destination.md') });
    expect(await h.hook({ ...patch, signal: AbortSignal.abort() }, next)).toEqual({ kind: 'cancel' });
    expect(next).not.toHaveBeenCalled();
});

test('uses RC1 home expansion and resolves aliases of missing destinations before the first read', async ({ onTestFinished }) => {
    const h = await guardedHarness();
    onTestFinished(h.dispose);
    vi.stubEnv(process.platform === 'win32' ? 'USERPROFILE' : 'HOME', h.projectRoot);
    onTestFinished(() => {
        vi.unstubAllEnvs();
    });
    await mkdir(path.join(h.projectRoot, 'guarded'));
    await symlink(path.join(h.projectRoot, 'guarded'), path.join(h.projectRoot, 'alias'), 'junction');
    const { read } = h.batch(movePatch.replace('guarded/last', '~/alias/new/last'));
    const next = vi.fn(async () => 'executed');
    expect(await h.hook(read, next)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('destination.md') });
    expect(h.state.activePaths).toEqual(expect.arrayContaining(['alias/new/last', 'guarded/new/last']));
    expect(next).not.toHaveBeenCalled();
});

test.for(['syntax', 'target', 'host'] as const)(
    'does not dispatch any sibling when the last patch has an invalid %s',
    async (failure, { onTestFinished }) => {
        const h = await createHarness();
        onTestFinished(h.dispose);
        const next = vi.fn(async () => 'executed');
        const { read, patch } = h.batch(failure === 'syntax' ? movePatch.slice(0, -8) : movePatch);
        if (failure === 'target') {
            const resolve = h.runtime.fs.resolve.bind(h.runtime.fs);
            vi.spyOn(h.runtime.fs, 'resolve').mockImplementation((raw, options) => {
                if (raw === 'guarded/last') throw new Error('unresolved final destination');
                return resolve(raw, options);
            });
        }
        if (failure === 'host')
            vi.spyOn(h.ctx.tools, 'get').mockReturnValue({ name: 'apply_patch', resolveHost: () => ({ id: 'missing-host' }) });
        const result = await h.hook(read, next);
        expect(result).toMatchObject({
            kind: 'deny',
            reason: expect.stringContaining(
                { syntax: 'invalid apply_patch', target: 'unresolved final destination', host: 'execution host unavailable' }[failure]
            )
        });
        expect(await h.hook(patch, next)).toEqual(result);
        expect(next).not.toHaveBeenCalled();
    }
);

test('preflights one complete PTC patch, blocks later children only for that root and does not promise rollback', async ({
    onTestFinished
}) => {
    const h = await guardedHarness();
    onTestFinished(h.dispose);
    const next = vi.fn(async () => 'executed');
    const parent = { token: Symbol(), host: undefined };
    const { patch, read } = h.batch(movePatch, { parent, rootCallId: 'program' });
    expect(await h.hook(patch, next)).toMatchObject({ kind: 'deny', reason: expect.stringMatching(/destination.md.*not rolled back/) });
    expect(h.state.activePaths).toEqual(['created', 'edited', 'removed', 'source', 'guarded/last']);
    expect(claimPendingFeedback(h.pendingFeedback, h.state.agent.id, patch.callId)?.shouldDeliver).toBe(true);
    expect(await h.hook({ ...read, parent, rootCallId: 'program' }, next)).toMatchObject({ kind: 'deny' });
    expect(h.pendingFeedback.size).toBe(0);
    expect(next).not.toHaveBeenCalled();
    h.acceptRules();
    expect(await h.hook({ ...patch, callId: 'retry', parent: { ...parent, token: Symbol() }, rootCallId: 'new-program' }, next)).toBe(
        'executed'
    );
});

test('uses the selected machine for prefixed siblings and bound nested patches, without local aliasing', async ({ onTestFinished }) => {
    const h = await guardedHarness();
    onTestFinished(h.dispose);
    const host = { id: 'remote', cwd: '/work' };
    const run = vi.fn(async (id: string, request: { op: string; path: string; cwd: string }, options: { signal: AbortSignal }) => {
        expect(id).toBe(host.id);
        expect(request.cwd).toBe(host.cwd);
        expect(request.op).toBe('resolve');
        expect(options.signal).toBe(read.signal);
        const real = path.join(h.projectRoot, request.path);
        return { display: real, real };
    });
    h.runtime.provide('execHosts', { handle: (id: string) => id, define: () => run, limits: { maxMessageBytes: 1048576 } });
    const definition = { name: 'remote_apply_patch', origin: { name: 'apply_patch' }, host: 'bound' as const, resolveHost: () => host };
    const toolStep = { declarations: [definition, { name: 'read' }] };
    const { read, patch } = h.batch(movePatch.replace('source', '~/source'), { name: definition.name, definition, host, toolStep });
    const next = vi.fn(async () => 'executed');
    expect(await h.hook({ ...read, toolStep }, next)).toBe('executed');
    expect(h.state.activePaths).toEqual(['public.txt']);
    const local = vi.spyOn(h.runtime.fs, 'resolve');
    expect(await h.hook({ ...patch, name: 'apply_patch', parent: { token: Symbol(), host }, rootCallId: 'program' }, next)).toBe(
        'executed'
    );
    expect(local).not.toHaveBeenCalled();
    const paths = ['created', 'edited', 'removed', '~/source', 'guarded/last'];
    expect(run.mock.calls.map(([, request]) => request.path)).toEqual([...paths, ...paths]);
});

test('claims one replan notice for concurrent calls in the same file batch', async () => {
    const harness = await createHarness();
    try {
        const calls = [
            { callId: 'read-1', name: 'read', paths: ['src/a.ts'] },
            { callId: 'read-2', name: 'read', paths: ['src/b.ts'] }
        ];
        const pending = new Map<string, PendingFeedback>();
        const result = denyCalls(calls, { callId: 'read-1' }, pending, harness.state, 'instructions refreshed');

        assert.equal(result.kind, 'deny');
        assert.equal(pending.size, 2);
        const claims = ['read-1', 'read-2'].map(callId => claimPendingFeedback(pending, 'agent-test', callId));
        assert.deepEqual(
            claims.map(claim => claim?.shouldDeliver),
            [true, false]
        );
        assert.equal(claims[0]?.feedback.reason, 'instructions refreshed');
        assert.equal(pending.size, 0);
    } finally {
        await harness.dispose();
    }
});

test.for([
    [false, false],
    [true, false],
    [false, true],
    [true, true]
] as const)('announces only active read mappings before any calls: %j', async ([files, directories], { onTestFinished }) => {
    const h = await createHarness({ settings: { redirectRootInstructionFiles: files, redirectInstructionDirectories: directories } });
    onTestFinished(h.dispose);
    await refreshState(h.ctx, h.store, h.state);
    expect(h.state.areaText.includes('AGENTS.md')).toBe(files);
    expect(h.state.areaText.includes('.cursor')).toBe(directories);
    expect(h.state.areaText.includes('agents/')).toBe(files || directories);
    const next = vi.fn(() => 'allowed');
    for (const [file, enabled] of [
        ['AGENTS.md', files],
        ['.cursor/rules/example.mdc', directories]
    ] as const) {
        const result = await h.run('read', file, h.hook, next);
        if (enabled) expect(result).toMatchObject({ kind: 'deny' });
        else expect(result).toBe('allowed');
    }
    await h.store.saveProjectSettings(h.projectRoot, {
        ...h.state.settings,
        redirectRootInstructionFiles: false,
        redirectInstructionDirectories: false
    });
    await refreshState(h.ctx, h.store, h.state);
    expect(h.state.areaText).not.toContain('agents/');
});

test.for(['AGENTS.md', 'absolute', 'alias', 'nested'])(
    'denies %s without rewriting or pre-adding the suggested path',
    async (variant, { onTestFinished }) => {
        const h = await createHarness({ settings: { redirectRootInstructionFiles: true } });
        onTestFinished(h.dispose);
        const { read } = h.batch(movePatch);
        const args = Object.freeze({ file_path: variant === 'absolute' ? path.join(h.projectRoot, 'AGENTS.md') : 'AGENTS.md' });
        const exec = Object.freeze({
            ...read,
            arguments: args,
            ...(variant === 'alias' && { name: 'local_read', definition: { name: 'local_read', origin: { name: 'read' } } }),
            ...(variant === 'nested' && { parent: { token: Symbol(), host: undefined }, rootCallId: 'program' })
        });
        h.setCalls([exec]);
        const next = vi.fn(async () => 'ran');
        expect(await h.hook(exec, next)).toMatchObject({ kind: 'deny', reason: expect.stringMatching(/separate read.*agents\/AGENTS.md/) });
        expect(next).not.toHaveBeenCalled();
        expect(exec.arguments).toBe(args);
        expect(h.state.activePaths).toEqual(['AGENTS.md']);
        expect(h.pendingFeedback.size).toBe(0);
        expect(await h.run('read', path.join(h.projectRoot, 'agents/AGENTS.md'))).toBe('isolated root content');
        expect(h.state.activePaths).toEqual(['AGENTS.md', 'agents/AGENTS.md']);
    }
);

test('keeps the fixed replacement root when discovery and the working directory differ', async ({ onTestFinished }) => {
    const h = await createHarness({ settings: { redirectRootInstructionFiles: true }, configText: undefined });
    onTestFinished(h.dispose);
    await mkdir(path.join(h.projectRoot, 'other/dsh'), { recursive: true });
    await writeFile(path.join(h.projectRoot, 'other/dsh/agents-router.json'), '{"areas":{}}');
    await h.store.saveProjectSettings(h.projectRoot, { ...h.state.settings, instructionsRoot: 'other' });
    h.setDirectory(path.join(h.projectRoot, 'other'));
    expect(await h.run('read', '../AGENTS.md', h.hook, () => 'ran')).toMatchObject({
        kind: 'deny',
        reason: expect.stringContaining('agents/AGENTS.md')
    });
    for (const name of ['write', 'edit']) expect(await h.run(name, '../AGENTS.md', h.hook, () => 'ran')).toBe('ran');
    expect(await h.run('read', 'AGENTS.md', h.hook, () => 'ran')).toBe('ran');
});

test('checks a sibling move even when the read is isolated', async ({ onTestFinished }) => {
    const h = await createHarness({ settings: { redirectRootInstructionFiles: true } });
    onTestFinished(h.dispose);
    await writeFile(path.join(h.projectRoot, 'agents/rules/destination.md'), '---\npaths: ["guarded/**"]\n---\nReview move destination.');
    const { read, patch } = h.batch(movePatch);
    const original = { ...read, arguments: { file_path: 'AGENTS.md' } };
    h.setCalls([original, patch]);
    const next = vi.fn(async () => 'ran');
    const denial = await h.hook(patch, next);
    expect(denial).toMatchObject({ kind: 'deny', reason: expect.stringContaining('destination.md') });
    expect(await h.hook(original, next)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('agents/AGENTS.md') });
    expect(h.state.activePaths).toContain('guarded/last');
    expect(next).not.toHaveBeenCalled();
});

test('merge excludes only selected root rules with a valid config, including canonical aliases', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    // Разные ключи позволяют проверить изоляцию независимо от приоритета настроенного источника.
    await rename(path.join(h.projectRoot, 'agents/AGENTS.md'), path.join(h.projectRoot, 'agents/router.md'));
    await writeFile(path.join(h.projectRoot, '.cursor/rules/other.mdc'), 'other rule');
    await writeFile(path.join(h.projectRoot, 'CLAUDE.md'), 'other root');
    await symlink(h.projectRoot, path.join(h.projectRoot, '.codex'), 'junction');
    const settings = { ...DEFAULT_PROJECT_SETTINGS, mainFile: 'router.md', redirectRootInstructionFiles: true };
    const merged = await discoverProject(h.projectRoot, settings);
    const text = renderRules(selectRules(merged));
    expect(text).not.toContain('private root content');
    expect(text.match(/isolated root content/g)).toHaveLength(1);
    expect(text).toContain('other root');
    expect(merged.rules.some(rule => rule.sourcePath === '.cursor/rules/other.mdc')).toBe(true);
    expect(merged.rules.some(rule => rule.sourcePath === '.cursor/rules/example.mdc')).toBe(false);
    const directories = await discoverProject(h.projectRoot, {
        ...DEFAULT_PROJECT_SETTINGS,
        mainFile: 'router.md',
        redirectInstructionDirectories: true
    });
    expect(renderRules(selectRules(directories))).toContain('private root content');
    await writeFile(path.join(h.projectRoot, 'agents/dsh/agents-router.json'), '{');
    expect(renderRules(selectRules(await discoverProject(h.projectRoot, settings)))).toContain('private root content');
});

test('applies directory exclusions before merging rule aliases, without requiring replacements', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    await writeFile(path.join(h.projectRoot, 'AGENT.md'), 'independent root');
    await writeFile(path.join(h.projectRoot, '.claude/CLAUDE.md'), 'private main');
    await symlink(path.join(h.projectRoot, '.claude'), path.join(h.projectRoot, 'agents/rules/linked'), 'junction');
    const settings = { ...DEFAULT_PROJECT_SETTINGS, redirectInstructionDirectories: true };
    const merged = await discoverProject(h.projectRoot, settings);
    expect(merged.rules.map(rule => rule.sourcePath)).toEqual(['AGENT.md', 'agents/AGENTS.md', 'agents/rules/example.mdc']);
    await writeFile(path.join(h.projectRoot, 'agents/dsh/agents-router.json'), '{');
    expect((await discoverProject(h.projectRoot, settings)).rules.some(rule => rule.content === 'private main')).toBe(true);
});

test('fallback skips the excluded configured root but strict does not enable workspace sources', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    await mkdir(path.join(h.projectRoot, '.claude/dsh'));
    await writeFile(path.join(h.projectRoot, '.claude/dsh/agents-router.json'), '{"areas":{}}');
    const settings = { ...DEFAULT_PROJECT_SETTINGS, instructionsRoot: '.claude', redirectInstructionDirectories: true };
    const fallback = await discoverProject(h.projectRoot, { ...settings, discoveryMode: 'fallback' });
    expect(fallback.rules.map(rule => rule.sourcePath)).toEqual(['AGENTS.md']);
    expect((await discoverProject(h.projectRoot, { ...settings, discoveryMode: 'strict' })).rules).toEqual([]);
});

test('merge recognizes only the currently admitted native version, not identical text in another source', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    await writeFile(path.join(h.projectRoot, 'CLAUDE.md'), 'private root content');
    const events: RouterMessage[] = [];
    const session = { ...h.state.agent.session, deriveMessages: () => events };
    const state = { ...h.state, agent: { ...h.state.agent, session } };
    const native = (action: string, value: string) =>
        events.push({
            role: 'user',
            source: { kind: 'agent-instructions', form: 'instructions', changes: [{ path: 'AGENTS.md', scope: '.\0AGENTS.md', action }] },
            content: [
                {
                    type: 'text',
                    text: `<system-reminder>\n${action === 'replace' ? 'Updated instructions' : 'Instructions'} from: AGENTS.md\n\n${value}\n</system-reminder>`
                }
            ]
        });
    const refresh = async () => (await refreshState(h.ctx, h.store, state)).text;
    native('set', 'private root content');
    expect(await refresh()).not.toContain('Source: AGENTS.md');
    expect(state.text).toContain('Source: CLAUDE.md');
    native('remove', 'gone');
    expect(await refresh()).toContain('Source: AGENTS.md');
    native('replace', 'notice\n\nprivate root');
    expect(await refresh()).toContain('Source: AGENTS.md');
    native('replace', 'notice\n\nprivate root content');
    expect(await refresh()).not.toContain('Source: AGENTS.md');
    await writeFile(path.join(h.projectRoot, 'AGENTS.md'), 'new revision');
    expect(await refresh()).toContain('new revision');
    events.length = 0;
    expect(await refresh()).toContain('Source: AGENTS.md');
});

test('merge compares the RC1 candidate spelling with the actual file name using host path semantics', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    await writeFile(path.join(h.projectRoot, 'claude.md'), 'private root content');
    const events: RouterMessage[] = [
        {
            role: 'user',
            source: { kind: 'agent-instructions', form: 'instructions', changes: [{ action: 'set', path: 'CLAUDE.md' }] },
            content: [{ type: 'text', text: 'Instructions from: CLAUDE.md\n\nprivate root content' }]
        }
    ];
    const session = { ...h.state.agent.session, deriveMessages: () => events };
    const state = { ...h.state, agent: { ...h.state.agent, session } };
    const { text } = await refreshState(h.ctx, h.store, state);
    expect(text.includes('Source: claude.md')).toBe(process.platform !== 'win32');
    expect(text).toContain('Source: AGENTS.md');
    await writeFile(path.join(h.projectRoot, 'claude.md'), 'updated body');
    expect((await refreshState(h.ctx, h.store, state)).text).toContain('updated body');
});

test('honors the configured local host alias without treating a remote instruction as local', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    const events: RouterMessage[] = [];
    const session = { ...h.state.agent.session, deriveMessages: () => events };
    const state = { ...h.state, agent: { ...h.state.agent, session } };
    const ctx = { ...h.ctx, localAlias: 'desk' };
    for (const host of ['remote', 'desk']) {
        events.push({
            role: 'user',
            source: { kind: 'agent-instructions', form: 'instructions', changes: [{ action: 'set', path: 'AGENTS.md' }] },
            content: [{ type: 'text', text: `Instructions from: AGENTS.md on host "${host}"\n\nprivate root content` }]
        });
        expect((await refreshState(ctx, h.store, state)).text.includes('Source: AGENTS.md')).toBe(host === 'remote');
    }
});

test('does not even enumerate excluded rule directories or their aliases', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    await symlink(path.join(h.projectRoot, '.cursor/rules'), path.join(h.projectRoot, 'agents/rules/linked'), 'junction');
    await symlink(path.join(h.projectRoot, '.cursor/rules'), path.join(h.projectRoot, '.cursor/rules/cycle'), 'junction');
    const snapshot = await discoverProject(h.projectRoot, { ...DEFAULT_PROJECT_SETTINGS, redirectInstructionDirectories: true });
    expect(snapshot.diagnostics.filter(item => item.code === 'symlink-cycle')).toEqual([]);
});

test('a configured area pointing at an excluded directory does not enumerate its main file', async ({ onTestFinished }) => {
    const h = await createHarness({ configText: '{"areas":{"front":{"path":["src/"]}}}' });
    onTestFinished(h.dispose);
    await symlink(path.join(h.projectRoot, '.claude'), path.join(h.projectRoot, 'agents/front'), 'junction');
    const snapshot = await discoverProject(h.projectRoot, { ...DEFAULT_PROJECT_SETTINGS, redirectInstructionDirectories: true });
    expect(snapshot.areasConfigValid).toBe(true);
    expect(snapshot.areas.get('front')?.available).toBe(false);
});

test('the lexical fallback root remains excluded even when it points at another directory', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    const root = path.join(h.projectRoot, 'child');
    await mkdir(path.join(root, 'policy/dsh'), { recursive: true });
    await writeFile(path.join(root, 'policy/dsh/agents-router.json'), '{"areas":{}}');
    await writeFile(path.join(root, 'policy/AGENTS.md'), 'excluded');
    await symlink(path.join(root, 'policy'), path.join(root, '.agents'), 'junction');
    const snapshot = await discoverProject(root, {
        ...DEFAULT_PROJECT_SETTINGS,
        redirectInstructionDirectories: true,
        instructionDirectoryNames: ['.agents']
    });
    expect(snapshot.areasConfigValid).toBe(true);
    expect(snapshot.rules).toEqual([]);
});

test('does not infer a past alias target from the current filesystem', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    const events: RouterMessage[] = [
        {
            role: 'user',
            source: { kind: 'agent-instructions', form: 'instructions', changes: [{ action: 'set', path: 'linked/AGENTS.md' }] },
            content: [{ type: 'text', text: 'Instructions from: linked/AGENTS.md\n\nprivate root content' }]
        }
    ];
    await symlink(h.projectRoot, path.join(h.projectRoot, 'linked'), 'junction');
    const session = { ...h.state.agent.session, deriveMessages: () => events };
    const state = { ...h.state, agent: { ...h.state.agent, session } };
    expect((await refreshState(h.ctx, h.store, state)).text).toContain('Source: AGENTS.md');
});

test('only the latest retained user snapshot admits the right source, revision and rule body', async ({ onTestFinished }) => {
    const h = await guardedHarness();
    onTestFinished(h.dispose);
    const selected = selectRules(await discoverProject(h.projectRoot), ['guarded/last']);
    const rule = selected.find(item => item.sourcePath.endsWith('destination.md'));
    assert.ok(rule);
    const events: RouterMessage[] = [];
    const session = { ...h.state.agent.session, deriveMessages: () => events };
    const text = renderRules(selected);
    const snapshot = (value = text): RouterMessage => ({
        role: 'user',
        content: [{ type: 'text', text: value }],
        source: { kind: 'runtime-context', form: 'snapshot', sections: [{ name: RULE_CONTEXT, text: value }] }
    });
    events.push(snapshot(), { role: 'system', source: { kind: 'system-prompt' } });
    expect(historyHasRule(session, rule)).toBe(true);
    for (const invalid of [
        snapshot(''),
        snapshot(text.replace(rule.sourcePath, 'other.md')),
        snapshot(text.replace(rule.content.trim(), 'notice')),
        snapshot(text.replace(`Revision: ${rule.hash}`, `Revision: ${rule.hash}0`)),
        { role: 'user', source: { kind: 'runtime-context', form: 'notice', summary: text } }
    ]) {
        events.push(invalid);
        expect(historyHasRule(session, rule)).toBe(false);
    }
    events.push({ ...snapshot(), role: 'assistant' });
    expect(historyHasRule(session, rule)).toBe(false);
    events.push(snapshot());
    expect(historyHasRule(session, rule)).toBe(true);
});

test('handles RC1 host headings, separate deltas and ambiguous instruction boundaries without leaking a tail', async ({
    onTestFinished
}) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    const settings = { ...DEFAULT_PROJECT_SETTINGS, redirectRootInstructionFiles: true };
    const root = { action: 'set', path: 'AGENTS.md' };
    const nested = { action: 'set', path: 'src/AGENTS.md' };
    const globalChange = { action: 'replace', path: '$DSH_HOME/AGENTS.md' };
    const first =
        '<system-reminder>\nInstructions from: AGENTS.md on host "local"\n\nprivate\n\nInstructions from: src/AGENTS.md on host "local"\n\nnested\n</system-reminder>';
    const last =
        '<system-reminder>\nUpdated instructions from: $DSH_HOME/AGENTS.md\n\nglobal\n\nAdditional instructions from: AGENTS.md\n\nprivate delta\n</system-reminder>';
    const filter = (a: string, b: string) =>
        filterInstructionMessages(
            [
                {
                    source: { kind: 'agent-instructions', changes: [root, nested, globalChange, root] },
                    content: [a, b].map(text => ({ type: 'text', text }))
                }
            ],
            h.projectRoot,
            settings
        );
    const result = await filter(first, last);
    expect(result[0]?.source?.changes).toEqual([nested, globalChange]);
    expect(result[0]?.content?.map(block => block.text)).toEqual([
        '<system-reminder>\nInstructions from: src/AGENTS.md on host "local"\n\nnested\n</system-reminder>',
        '<system-reminder>\nUpdated instructions from: $DSH_HOME/AGENTS.md\n\nglobal\n</system-reminder>'
    ]);
    expect(await filter(first.replace('private', 'private\nInstructions from: src/AGENTS.md\n\nprivate tail'), last)).toEqual([]);
    expect(await filter(first, 'private tail')).toEqual([]);
    const removal = { action: 'remove', path: 'old/AGENTS.md' };
    const replaced = await filterInstructionMessages(
        [
            {
                source: { kind: 'agent-instructions', baseline: true, changes: [removal, root, nested] },
                content: [{ type: 'text', text: first }]
            }
        ],
        h.projectRoot,
        settings
    );
    expect(replaced[0]?.source?.changes).toEqual([removal, nested]);
    expect(replaced[0]?.content?.[0]?.text).toBe(result[0]?.content?.[0]?.text);
});

test('filters only redirected root instruction sections and preserves message metadata', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    const settings = { ...DEFAULT_PROJECT_SETTINGS, redirectRootInstructionFiles: true };
    const globalChange = { action: 'set', scope: 'user-global', path: '$DSH_HOME/AGENTS.md' };
    const rootChange = { action: 'set', scope: '.', path: 'AGENTS.md' };
    const nestedChange = { action: 'set', scope: 'src', path: 'src/AGENTS.md' };
    const autoMessage = {
        id: 'auto-instructions',
        role: 'user',
        content: [
            {
                type: 'text',
                text: [
                    '<system-reminder>',
                    '',
                    'Instructions from: $DSH_HOME/AGENTS.md',
                    '',
                    'global guidance',
                    '',
                    'Instructions from: AGENTS.md',
                    '',
                    'root guidance',
                    '',
                    'Instructions from: src/AGENTS.md',
                    '',
                    'nested guidance',
                    '</system-reminder>'
                ].join('\n')
            }
        ],
        source: { kind: 'agent-instructions', form: 'instructions', custom: 'kept', changes: [globalChange, rootChange, nestedChange] }
    };
    const unrelatedMessage = {
        id: 'unrelated',
        role: 'user',
        content: [{ type: 'text', text: 'other context' }],
        source: { kind: 'other' }
    };
    const filtered = await filterInstructionMessages([autoMessage, unrelatedMessage], h.projectRoot, settings);

    assert.equal(filtered.length, 2);
    const filteredAuto = filtered[0];
    const text = instructionText(filteredAuto);
    assert.ok(text);
    assert.equal(text.includes('root guidance'), false);
    assert.match(text, /nested guidance/);
    assert.match(text, /global guidance/);
    assert.ok(isFilteredInstructionMessage(filteredAuto));
    assert.deepEqual(filteredAuto.source.changes, [globalChange, nestedChange]);
    assert.equal(filteredAuto.source.kind, 'agent-instructions');
    assert.equal(filteredAuto.source.form, 'instructions');
    assert.equal(filteredAuto.source.custom, 'kept');
    assert.equal(filtered[1], unrelatedMessage);
    assert.deepEqual(
        await filterInstructionMessages(
            [{ ...autoMessage, content: [{ type: 'text', text: 'unrecognized format with root guidance' }] }],
            h.projectRoot,
            settings
        ),
        []
    );
});

test('maps selected directories and their aliases to the same separate read', async () => {
    const harness = await createHarness({
        settings: {
            redirectInstructionDirectories: true,
            instructionDirectoryNames: ['.cursor', '.claude']
        }
    });
    try {
        const cursor = path.join(harness.projectRoot, '.cursor', 'rules', 'example.mdc');
        const claude = path.join(harness.projectRoot, '.claude', 'rules', 'example.mdc');
        await symlink(path.dirname(cursor), path.join(harness.projectRoot, 'alias'), 'junction');
        const next = vi.fn(() => 'ran');
        for (const file of [cursor, claude, 'alias/example.mdc']) {
            expect(await harness.run('read', file, harness.hook, next, true)).toMatchObject({
                kind: 'deny',
                reason: expect.stringContaining('agents/rules/example.mdc')
            });
        }
        expect(next).not.toHaveBeenCalled();
        expect(harness.state.activePaths).not.toContain('agents/rules/example.mdc');
        assert.equal(
            await harness.run('read', path.join(harness.projectRoot, '.other', 'rules', 'unmapped.mdc'), harness.hook, undefined, true),
            'private unmapped content'
        );
        assert.equal(
            await harness.run('read', path.join(harness.projectRoot, 'agents', 'rules', 'example.mdc'), harness.hook, undefined, true),
            'isolated directory content'
        );
    } finally {
        await harness.dispose();
    }
});

test('does not treat an unrelated link under agents as a replacement', async ({ onTestFinished }) => {
    const h = await createHarness({ settings: { redirectInstructionDirectories: true } });
    onTestFinished(h.dispose);
    await symlink(path.join(h.projectRoot, '.other'), path.join(h.projectRoot, 'agents/assets'), 'junction');
    const file = path.join(h.projectRoot, 'agents/assets/rules/unmapped.mdc');
    expect(await h.run('read', file)).toBe('private unmapped content');
    await writeFile(path.join(h.projectRoot, '.claude/assets'), 'not a directory');
    await mkdir(path.join(h.projectRoot, '.cursor/assets/rules/unmapped.mdc'), { recursive: true });
    expect(await h.run('read', file)).toBe('private unmapped content');
});

test('keeps both real workset paths for a selected link, without adding a third suggested path', async ({ onTestFinished }) => {
    const h = await createHarness({ settings: { redirectInstructionDirectories: true } });
    onTestFinished(h.dispose);
    await symlink(path.join(h.projectRoot, 'agents/rules'), path.join(h.projectRoot, '.cursor/alias'), 'junction');
    const result = await h.run('read', '.cursor/alias/example.mdc', h.hook, () => 'ran');
    expect(result).toMatchObject({ kind: 'deny', reason: expect.stringMatching(/missing/) });
    expect(h.state.activePaths).toEqual(['.cursor/alias/example.mdc', 'agents/rules/example.mdc']);
    await mkdir(path.join(h.projectRoot, 'agents/shared'));
    await writeFile(path.join(h.projectRoot, 'agents/shared/example.mdc'), 'isolated content');
    await symlink(path.join(h.projectRoot, 'agents/shared'), path.join(h.projectRoot, '.claude/shared'), 'junction');
    const shared = await h.run('read', '.claude/shared/example.mdc', h.hook, () => 'ran');
    expect(shared).toMatchObject({ kind: 'deny', reason: expect.stringContaining('agents/shared/example.mdc') });
    expect(h.state.activePaths).toContain('agents/shared/example.mdc');
    expect(await h.run('read', path.join(h.projectRoot, 'agents/shared/example.mdc'))).toBe('isolated content');
});

test('does not redirect disabled, unmatched, or already isolated reads', async () => {
    const settingsOff = await createHarness();
    try {
        assert.equal(await settingsOff.run('read', path.join(settingsOff.projectRoot, 'AGENTS.md')), 'private root content');
    } finally {
        await settingsOff.dispose();
    }

    const harness = await createHarness({
        settings: {
            redirectRootInstructionFiles: true,
            rootInstructionFileNames: ['AGENTS.md'],
            redirectInstructionDirectories: true,
            instructionDirectoryNames: ['.cursor', '.claude']
        }
    });
    try {
        assert.equal(
            await harness.run('read', path.join(harness.projectRoot, '.other', 'rules', 'unmapped.mdc')),
            'private unmapped content'
        );
        assert.equal(await harness.run('read', path.join(harness.projectRoot, 'agents', 'AGENTS.md')), 'isolated root content');
        assert.equal(await harness.run('read_image', path.join(harness.projectRoot, 'AGENTS.md')), 'private root content');
        const inactiveHook = createPreflightHook<string>(
            harness.ctx,
            harness.store,
            new Map<string, RouterState>(),
            harness.feedbackByStep,
            harness.targets
        );
        assert.equal(await harness.run('read', path.join(harness.projectRoot, 'AGENTS.md'), inactiveHook), 'private root content');
    } finally {
        await harness.dispose();
    }
});

test('denies a matching read when its destination is missing without reading the source', async () => {
    const harness = await createHarness({
        settings: {
            redirectRootInstructionFiles: true,
            rootInstructionFileNames: ['AGENTS.md']
        }
    });
    try {
        await rm(path.join(harness.projectRoot, 'agents', 'AGENTS.md'));
        const result = await harness.run('read', path.join(harness.projectRoot, 'AGENTS.md'));
        assert.ok(typeof result !== 'string');
        if (result.kind !== 'deny') throw new Error('Expected a preflight denial');
        assert.match(result.reason, /missing/i);
        expect(result.reason).not.toContain('separate read');
        assert.equal(result.reason.includes('private root content'), false);
    } finally {
        await harness.dispose();
    }
});

test('denies a matching read when its destination symlink escapes agents', async context => {
    const harness = await createHarness({
        settings: {
            redirectInstructionDirectories: true,
            instructionDirectoryNames: ['.cursor']
        }
    });
    const link = path.join(harness.projectRoot, 'agents', 'rules', 'linked');
    try {
        const sourceDirectory = path.join(harness.projectRoot, '.cursor', 'rules', 'linked');
        const outsideDirectory = path.join(harness.projectRoot, 'outside-rules');
        await mkdir(sourceDirectory, { recursive: true });
        await mkdir(outsideDirectory);
        await writeFile(path.join(sourceDirectory, 'secret.mdc'), 'private source content', 'utf8');
        await writeFile(path.join(outsideDirectory, 'secret.mdc'), 'outside destination content', 'utf8');
        try {
            await symlink(outsideDirectory, link, 'junction');
        } catch (error) {
            if (
                process.platform === 'win32' &&
                error instanceof Error &&
                'code' in error &&
                typeof error.code === 'string' &&
                ['EACCES', 'EPERM'].includes(error.code)
            )
                return context.skip('directory junctions are unavailable');
            throw error;
        }
        let nextCalls = 0;
        const result = await harness.run('read', path.join(sourceDirectory, 'secret.mdc'), harness.hook, () => {
            nextCalls++;
            return 'private source content';
        });
        assert.ok(typeof result !== 'string');
        if (result.kind !== 'deny') throw new Error('Expected a preflight denial');
        assert.equal(nextCalls, 0);
        assert.equal(result.reason.includes('private source content'), false);
        expect(await harness.run('read', path.join(link, 'secret.mdc'), harness.hook, () => 'escaped')).toMatchObject({ kind: 'deny' });
        assert.match(result.reason, /unsafe/i);
        expect(result.reason).not.toContain('separate read');
    } finally {
        await rm(link, { recursive: true, force: true });
        await harness.dispose();
    }
});

test.for([
    ['strict', 'realpath'],
    ['merge', 'realpath'],
    ['strict', 'readdir'],
    ['merge', 'readdir']
] as const)('denies the batch on absolute root access failure in %s during %s', async ([discoveryMode, operation], { onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    const instructionsRoot = path.join(h.projectRoot, 'agents');
    await h.store.saveProjectSettings(h.projectRoot, {
        ...h.state.settings,
        discoveryMode,
        instructionsRoot,
        redirectRootInstructionFiles: true,
        resolverMode: 'absolute'
    });
    await refreshState(h.ctx, h.store, h.state);
    const verified = h.state.validatedIsolationRoot;
    expect(verified).toBeTruthy();
    const { read, patch } = h.batch(movePatch);
    const next = vi.fn(async () => 'executed');
    const { realpath, readdir } = fs;
    const spy =
        operation === 'realpath'
            ? vi.spyOn(fs, 'realpath').mockImplementation(async (file, options) => {
                  if (file === instructionsRoot) throw Object.assign(new Error('access denied'), { code: 'EACCES' });
                  return realpath(file, options);
              })
            : vi.spyOn(fs, 'readdir').mockImplementation(async (file, options) => {
                  if (file === instructionsRoot || file === path.join(instructionsRoot, 'dsh'))
                      throw Object.assign(new Error('cannot list directory'), { code: 'EIO' });
                  return readdir(file, options);
              });
    syncBuiltinESMExports();
    const result = await h.hook(read, next).finally(() => {
        spy.mockRestore();
        syncBuiltinESMExports();
    });
    expect(result).toMatchObject({ kind: 'deny', reason: expect.stringContaining('could not read all configured project rules') });
    expect(h.state.snapshot).toMatchObject({ complete: false, rulesComplete: false });
    expect(h.state.validatedIsolationRoot).toBe(verified);
    expect(await h.hook(patch, next)).toEqual(result);
    expect(next).not.toHaveBeenCalled();
    await h.hook({ ...read, signal: new AbortController().signal }, next);
    expect(h.state.snapshot?.rulesComplete).toBe(true);
});

test.for(['relative', 'absolute'] as const)(
    'rejects a directory replacement hard-linked to an original in %s',
    async (resolverMode, { onTestFinished }) => {
        const h = await createHarness({
            settings: { redirectInstructionDirectories: true, instructionDirectoryNames: ['.cursor', '.claude'] }
        });
        onTestFinished(h.dispose);
        const source = path.join(h.projectRoot, 'agents');
        let root = source;
        if (resolverMode === 'absolute') {
            root = await mkdtemp(path.join(testTempDir(), 'dsh-router-identity-'));
            onTestFinished(() => rm(root, { recursive: true, force: true }));
            await mkdir(path.join(root, 'rules'));
            await mkdir(path.join(root, 'dsh'));
            await writeFile(path.join(root, 'dsh/agents-router.json'), '{}');
            await h.store.saveProjectSettings(h.projectRoot, { ...h.state.settings, resolverMode, instructionsRoot: root });
        }
        const replacement = path.join(root, 'rules/example.mdc');
        const original = path.join(h.projectRoot, '.cursor/rules/example.mdc');
        if (resolverMode === 'relative') await rm(replacement);
        await hardLink(original, replacement);
        const next = vi.fn(() => 'exposed');
        const denial = { kind: 'deny', reason: expect.stringContaining('protected original') };
        expect(await h.run('read', original, h.hook, next)).toMatchObject(denial);
        expect(h.state.text).not.toContain('private cursor content');
        expect(await h.run('read', path.join(h.projectRoot, '.claude/rules/example.mdc'), h.hook, next)).toMatchObject(denial);
        expect(await h.run('read', replacement, h.hook, next)).toMatchObject(denial);
        if (resolverMode === 'absolute') {
            await symlink(path.join(h.projectRoot, '.other'), path.join(root, 'outside'), 'junction');
            await mkdir(path.join(h.projectRoot, '.cursor/outside/rules'), { recursive: true });
            await writeFile(path.join(h.projectRoot, '.cursor/outside/rules/unmapped.mdc'), 'private');
            expect(await h.run('read', path.join(root, 'outside/rules/unmapped.mdc'), h.hook, next)).toMatchObject({ kind: 'deny' });
            expect(h.state.activePaths.some(file => path.isAbsolute(file))).toBe(false);
        }
        expect(next).not.toHaveBeenCalled();
    }
);

test('checks a direct read of the canonical external root behind a junction', async ({ onTestFinished }) => {
    const h = await createHarness();
    onTestFinished(h.dispose);
    const fixture = await mkdtemp(path.join(testTempDir(), 'dsh-router-junction-'));
    onTestFinished(() => rm(fixture, { recursive: true, force: true }));
    const actual = path.join(fixture, 'actual');
    const alias = path.join(fixture, 'alias');
    await mkdir(path.join(actual, 'dsh'), { recursive: true });
    await writeFile(path.join(actual, 'dsh/agents-router.json'), '{}');
    await symlink(actual, alias, 'junction');
    const original = path.join(h.projectRoot, 'AGENTS.md');
    const replacement = path.join(actual, 'AGENTS.md');
    await hardLink(original, replacement);
    await h.store.saveProjectSettings(h.projectRoot, {
        ...h.state.settings,
        resolverMode: 'absolute',
        instructionsRoot: alias,
        redirectRootInstructionFiles: true
    });
    await refreshState(h.ctx, h.store, h.state);
    expect(renderInstructionRoots(h.state)).toContain(actual);
    expect(await h.run('read', replacement)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('protected original') });
    expect(h.state.activePaths).toEqual([]);
    await symlink(actual, path.join(h.projectRoot, 'linked'), 'junction');
    expect(await h.run('read', path.join(h.projectRoot, 'linked/AGENTS.md'))).toMatchObject({
        kind: 'deny',
        reason: expect.stringContaining('protected original')
    });
});

test('does not retain isolation when the active fallback is still available but has invalid config', async ({ onTestFinished }) => {
    const h = await createHarness({ settings: { redirectRootInstructionFiles: true } });
    onTestFinished(h.dispose);
    const fallback = path.join(h.projectRoot, '.agents');
    await rename(path.join(h.projectRoot, 'agents'), fallback);
    await refreshState(h.ctx, h.store, h.state);
    expect(h.state.validatedIsolationRoot).toBeTruthy();
    await writeFile(path.join(fallback, 'dsh/agents-router.json'), '{invalid');
    await refreshState(h.ctx, h.store, h.state);
    expect(h.state.validatedIsolationRoot).toBeUndefined();
    expect(h.state.text).toContain('private root content');
});

test('keeps absolute read isolation while the instruction root is unavailable and recovers without saving', async () => {
    const harness = await createHarness();
    const external = await mkdtemp(path.join(testTempDir(), 'dsh-router-external-'));
    try {
        const setup = async () => {
            await mkdir(path.join(external, 'dsh'), { recursive: true });
            await writeFile(path.join(external, 'dsh', 'agents-router.json'), '{}');
            await writeFile(path.join(external, 'AGENTS.md'), 'external replacement');
        };
        await setup();
        const settings = {
            resolverMode: 'absolute',
            discoveryMode: 'merge',
            instructionsRoot: external,
            redirectRootInstructionFiles: true,
            mainFile: 'router.md'
        };
        assert.equal((await harness.store.saveProjectSettings(harness.projectRoot, settings)).saved, true);
        const original = path.join(harness.projectRoot, 'AGENTS.md');
        const replacement = path.join(external, 'AGENTS.md');
        const expected = { kind: 'deny', reason: expect.stringContaining(JSON.stringify(replacement)) };
        expect(await harness.run('read', original, harness.hook, undefined, true)).toMatchObject(expected);
        expect(harness.state.areaText).toContain(external.replaceAll('\\', '/'));
        expect(await harness.run('read', replacement)).toBe('external replacement');
        assert.notInclude(harness.state.text, 'private root content');
        await rm(external, { recursive: true });
        // Восстановление сессии не может опираться на прежний объект RouterState.
        const restored = { ...harness.state, validatedIsolationRoot: undefined, snapshot: undefined };
        await refreshState(harness.ctx, harness.store, restored);
        expect(restored.validatedIsolationRoot).toBeTruthy();
        expect(restored.areaText).toContain('Do not retry the original');
        const denied = await harness.run('read', original);
        expect(denied).toMatchObject({ kind: 'deny', reason: expect.stringContaining('instructions-root-unavailable') });
        assert.isTrue(Boolean(harness.state.validatedIsolationRoot));
        assert.notInclude(harness.state.text, 'private root content');
        assert.equal(harness.state.snapshot?.resolvedInstructionsRoot, null);
        assert.equal(await harness.run('write', original), 'private root content');
        assert.equal(await harness.run('edit', original), 'private root content');
        await setup();
        expect(await harness.run('read', original)).toMatchObject(expected);
        expect(await harness.run('read', replacement)).toBe('external replacement');
        assert.isFalse([...harness.state.runtimeDiagnostics.values()].some(item => item.code === 'instructions-root-unavailable'));
    } finally {
        await rm(external, { recursive: true, force: true });
        await harness.dispose();
    }
});

test('does not expose protected originals when the relative discovery root disappears', async () => {
    const harness = await createHarness({ settings: { redirectRootInstructionFiles: true } });
    try {
        const original = path.join(harness.projectRoot, 'AGENTS.md');
        const agents = path.join(harness.projectRoot, 'agents');
        const replacement = path.join(agents, 'AGENTS.md');
        expect(await harness.run('read', original)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('agents/AGENTS.md') });
        expect(await harness.run('read', replacement)).toBe('isolated root content');
        await rm(replacement);
        await hardLink(original, replacement);
        const alias = await harness.run('read', original);
        expect(alias).toMatchObject({ kind: 'deny', reason: expect.stringContaining('protected original') });
        expect(await harness.run('read', replacement)).toMatchObject({
            kind: 'deny',
            reason: expect.stringContaining('protected original')
        });
        await mkdir(path.join(harness.projectRoot, '.agents'));
        await rename(agents, path.join(harness.projectRoot, 'away'));
        const absent = await harness.run('read', original);
        expect(absent).toMatchObject({ kind: 'deny', reason: expect.stringContaining('missing') });
        assert.notInclude(harness.state.text, 'private root content');
        await harness.store.saveProjectSettings(harness.projectRoot, { ...harness.state.settings, instructionsRoot: 'another' });
        await refreshState(harness.ctx, harness.store, harness.state);
        expect(harness.state.validatedIsolationRoot).toBeUndefined();
    } finally {
        await harness.dispose();
    }
});

test('matches an external rule against a workspace file without rewriting relative Markdown', async () => {
    const harness = await createHarness();
    const external = await mkdtemp(path.join(testTempDir(), 'dsh-router-context-'));
    try {
        await mkdir(path.join(external, 'dsh'));
        await mkdir(path.join(external, 'front', 'rules'), { recursive: true });
        await writeFile(path.join(external, 'dsh', 'agents-router.json'), JSON.stringify({ areas: { front: { path: ['src/'] } } }));
        const markdown = '[Компоненты](src/components/)\n\nпроверь src/components/';
        await writeFile(path.join(external, 'front', 'rules', 'paths.md'), `---\nglobs: 'src/components/**'\n---\n${markdown}`);
        await mkdir(path.join(harness.projectRoot, 'src', 'components'), { recursive: true });
        await writeFile(path.join(harness.projectRoot, 'src', 'components', 'demo.ts'), 'project content');
        await harness.store.saveProjectSettings(harness.projectRoot, {
            resolverMode: 'absolute',
            discoveryMode: 'strict',
            instructionsRoot: external
        });
        const result = await harness.run('read', path.join('src', 'components', 'demo.ts'));
        assert.isObject(result);
        assert.include(harness.state.text, markdown);
        assert.notInclude(harness.state.text, '@instructions/');
        const roots = renderInstructionRoots(harness.state);
        assert.include(roots, '@workspace/ and unprefixed relative paths');
        assert.include(roots, harness.projectRoot);
        assert.include(roots, '@instructions/');
        assert.include(roots, external);
        assert.include(roots, 'not file tool syntax or access permissions');
        const api = await readRouterState(
            harness.ctx,
            harness.store,
            new Map([[harness.state.agent.id, harness.state]]),
            harness.state.sessionId
        );
        assert.include(api, { resolverMode: 'absolute', workspaceRoot: harness.projectRoot, instructionsRoot: external });
    } finally {
        await rm(external, { recursive: true, force: true });
        await harness.dispose();
    }
});

test('keeps the original read when the area configuration is missing or invalid and reports a warning', async () => {
    for (const configText of [undefined, '{invalid']) {
        const harness = await createHarness({
            settings: { redirectRootInstructionFiles: true, rootInstructionFileNames: ['AGENTS.md'] },
            configText
        });
        try {
            assert.equal(await harness.run('read', path.join(harness.projectRoot, 'AGENTS.md')), 'private root content');
            assert.ok([...harness.state.runtimeDiagnostics.values()].some(({ code }) => code === 'instruction-redirection-config'));
            expect(harness.state.areaText).not.toContain('agents/');
        } finally {
            await harness.dispose();
        }
    }
});
