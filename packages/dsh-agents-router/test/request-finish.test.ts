import { mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { assert, expect, onTestFinished, test, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import * as router from '../src/host/services/plugin.ts';
import type { RouterMessage } from '../src/host/services/sessionController.ts';
import { RouterStore } from '../src/host/services/store.ts';
import { DEFAULT_PROJECT_SETTINGS, RULE_CONTEXT } from '../src/shared/constants/index.ts';

interface Retry {
    readonly kind: 'retry';
    readonly beforeResend?: () => Promise<void>;
}

const overflow = { kind: 'error', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'overflow' } };
const cut = { kind: 'max-tokens', maxTokens: 128 };

async function harness(discoveryMode: 'merge' | 'strict' | 'fallback' = 'merge') {
    const root = await mkdtemp(path.join(testTempDir(), 'router-resend-'));
    const history: RouterMessage[] = [];
    for (const file of ['AGENTS.md', 'CLAUDE.md']) {
        const text = `Rule from ${file}`;
        await writeFile(path.join(root, file), text);
        history.push({
            role: 'user',
            source: { kind: 'agent-instructions', form: 'instructions', changes: [{ action: 'set', path: file }] },
            content: [{ type: 'text', text: `Instructions from: ${file}\n\n${text}` }]
        });
    }
    const store = new RouterStore();
    await store.saveProjectSettings(root, { ...DEFAULT_PROJECT_SETTINGS, discoveryMode });
    const ctx = new Context();
    onTestFinished(() => ctx.fiber.dispose());
    const deriveMessages = vi.fn(() => history);
    const agent = {
        id: 'retry',
        ctx: ctx.plugin(() => {}).ctx,
        session: { id: 'retry', header: { cwd: root }, deriveMessages }
    };
    const contexts = new Map<string, () => string>();
    ctx.provide('agents', { list: () => [agent] });
    ctx.provide('workingDirectory', { get: () => root });
    ctx.provide('tools', { register() {} });
    ctx.provide('skills', { registerProvider() {} });
    ctx.provide('systemPrompt', {
        context: ({ name, text }: { name: string; text: () => string }) => contexts.set(name, text),
        section() {}
    });
    const owner = await ctx
        .plugin({
            inject: router.inject,
            apply: (scope: Context) => router.apply(scope as Context & Parameters<typeof router.apply>[0])
        })
        .await();
    const rules = contexts.get(RULE_CONTEXT);
    assert.ok(rules);
    const listeners = ctx.events.dispatch('waterfall', ['agent/request-finish']);
    expect(listeners).toHaveLength(1);
    const [listener] = listeners;
    assert.ok(listener);
    deriveMessages.mockClear();
    const turn = new AbortController();
    const finish = async (reason: object, next: () => Promise<Retry | undefined>): Promise<Retry | undefined> =>
        listener({ agent, reason, signal: turn.signal }, next);
    return { finish, rules, history, deriveMessages, turn, owner };
}

test.for(['immediate', 'deferred'] as const)('restores only missing rules after %s compaction without another step', async timing => {
    const { finish, history, rules, deriveMessages } = await harness();
    expect(rules()).not.toContain('Rule from');
    const compact = vi.fn(async () => {
        await Promise.resolve();
        history.shift();
    });
    const next = vi.fn(async () => {
        if (timing === 'immediate') await compact();
        return Object.freeze({ kind: 'retry' as const, marker: 42, ...(timing === 'deferred' && { beforeResend: compact }) });
    });
    const action = await finish(timing === 'immediate' ? overflow : cut, next);
    expect(action).toMatchObject({ kind: 'retry', marker: 42 });
    expect(deriveMessages).not.toHaveBeenCalled();
    if (timing === 'deferred') expect(compact).not.toHaveBeenCalled();
    assert.ok(action?.beforeResend);
    await action.beforeResend();
    expect(next).toHaveBeenCalledTimes(1);
    expect(compact).toHaveBeenCalledTimes(1);
    expect(deriveMessages).toHaveBeenCalledTimes(1);
    expect(rules().match(/Rule from AGENTS\.md/g)).toHaveLength(1);
    expect(rules()).not.toContain('Rule from CLAUDE.md');
});

test.for([{ kind: 'stop' }, overflow])('does not retry or refresh on $kind without a retry decision', async reason => {
    const { finish, deriveMessages } = await harness();
    const next = vi.fn(async () => undefined);
    expect(await finish(reason, next)).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
    expect(deriveMessages).not.toHaveBeenCalled();
});

test.for(['strict', 'fallback'] as const)('passes the original retry through in %s mode', async mode => {
    const { finish, deriveMessages } = await harness(mode);
    const beforeResend = vi.fn(async () => {});
    const retry = Object.freeze({ kind: 'retry', beforeResend });
    const next = vi.fn(async () => retry);
    expect(await finish(cut, next)).toBe(retry);
    expect(next).toHaveBeenCalledTimes(1);
    expect(beforeResend).not.toHaveBeenCalled();
    expect(deriveMessages).not.toHaveBeenCalled();
});

test('propagates a failed decision without a retry', async () => {
    const { finish, deriveMessages } = await harness();
    const error = new Error('decision failed');
    const next = vi.fn(async () => {
        throw error;
    });
    await expect(finish(overflow, next)).rejects.toBe(error);
    expect(next).toHaveBeenCalledTimes(1);
    expect(deriveMessages).not.toHaveBeenCalled();
});

test.for(['failure', 'cancellation', 'unload'])('leaves instructions untouched on %s during preparation', async stop => {
    const { finish, history, rules, deriveMessages, turn, owner } = await harness();
    const error = new Error('preparation interrupted');
    const beforeResend = vi.fn(async () => {
        history.length = 0;
        if (stop === 'failure') throw error;
        if (stop === 'cancellation') turn.abort(error);
        if (stop === 'unload') await owner.dispose();
    });
    const action = await finish(cut, async () => ({ kind: 'retry', beforeResend }));
    assert.ok(action?.beforeResend);
    if (stop === 'failure') await expect(action.beforeResend()).rejects.toBe(error);
    else await action.beforeResend();
    if (stop === 'cancellation') expect(turn.signal.reason).toBe(error);
    expect(beforeResend).toHaveBeenCalledTimes(1);
    expect(deriveMessages).not.toHaveBeenCalled();
    expect(rules()).not.toContain('Rule from');
});
