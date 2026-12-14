import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Context } from '@deepseek-ai/cordis';
import { assert, expect, test, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import * as router from '../src/host/services/plugin.ts';
import { registerSkillsProvider } from '../src/host/services/skillsProvider.ts';
import { RouterStore } from '../src/host/services/store.ts';

interface SkillCandidate {
    path: string;
    name: string;
    description: string | undefined;
    whenToUse?: string;
    invocation?: { modelInvocable?: boolean; userInvocable?: boolean } | undefined;
    source: 'project-agents';
    provider: string;
    resourceBase: { kind: 'directory'; path: string };
    rank: number;
    locator: { name: string; sourcePath: string };
}

interface SkillDefinition {
    path: string;
    name: string;
    description: string | undefined;
    whenToUse?: string;
    invocation?: { modelInvocable?: boolean; userInvocable?: boolean } | undefined;
    source: 'project-agents';
    provider: string;
    resourceBase: { kind: 'directory'; path: string };
    content: string | undefined;
}

interface SkillProvider {
    name: string;
    list(options: { signal?: AbortSignal }): Promise<{ complete: boolean; candidates: readonly SkillCandidate[] }>;
    get(candidate: SkillCandidate, options: { signal?: AbortSignal }): Promise<SkillDefinition | undefined>;
}

interface GlobalSkill {
    name: string;
    provider?: string;
    path?: string;
}

const projectRoot = fileURLToPath(new URL('../examples/demo-project', import.meta.url));

function scopedAgent(setProvider: (provider: SkillProvider) => void, signal = new AbortController().signal) {
    return {
        skills: {
            registerProvider(create: (control: { signal: AbortSignal; invalidate: () => void }) => SkillProvider) {
                setProvider(create({ signal, invalidate: () => {} }));
            }
        }
    };
}

test('drops all agent registrations on Router unload and restores each live agent only once', async ({ onTestFinished }) => {
    const home = await mkdtemp(path.join(testTempDir(), 'dsh-router-lifecycle-'));
    const ctx = new Context();
    onTestFinished(async () => {
        await ctx.fiber.dispose();
        vi.unstubAllEnvs();
        await rm(home, { recursive: true, force: true });
    });
    vi.stubEnv('DSH_HOME', home);
    const agents = ['first', 'second'].map(id => ({
        id,
        ctx: ctx.plugin(() => {}).ctx,
        session: { id, header: { cwd: projectRoot, createdAt: 2 }, deriveMessages: () => [] }
    }));
    const store = new RouterStore(home);
    await store.resetSession('first', projectRoot, 1);
    for (const agent of agents) {
        await store.updateSession(agent.id, projectRoot, state => ({ ...state, activePaths: ['saved'] }));
    }
    const registered: string[] = [];
    const track =
        (name: string) =>
        ({ name: label }: { name: string }) => {
            registered.push(`${name}:${label}`);
        };
    ctx.provide('agents', { list: () => agents });
    ctx.provide('workingDirectory', { get: () => projectRoot });
    ctx.provide('tools', { register: track('tool') });
    ctx.provide('skills', {
        list: async () => [],
        registerProvider: (create: (control: { signal: AbortSignal; invalidate: () => void }) => SkillProvider) =>
            track('skill')(create({ signal: new AbortController().signal, invalidate: () => {} }))
    });
    ctx.provide('systemPrompt', { context: track('context'), section: track('section') });
    const counts = () => agents.map(agent => agent.ctx.fiber.getEffects().length);
    const base = counts();
    const subscriptions = () => ['agent/pre-step', 'system-prompt/assemble'].map(event => ctx.events.dispatch('waterfall', [event]).length);
    for (let round = 0; round < 2; round++) {
        registered.length = 0;
        const owner = await ctx
            .plugin({
                inject: router.inject,
                apply: (scope: Context) => router.apply(scope as Context & Parameters<typeof router.apply>[0])
            })
            .await();
        const duplicate = ctx.events.dispatch('serial', ['agent/created']);
        await Promise.all(duplicate.map(callback => callback({ agent: agents[0], source: 'resume' })));
        assert.deepEqual(
            counts(),
            base.map(value => value + 1)
        );
        assert.deepEqual(subscriptions(), [2, 2]);
        assert.equal(registered.length, 10);
        const first = (await store.loadSession('first', projectRoot)).state;
        assert.equal(first.createdAt, 2);
        assert.deepEqual(first.activePaths, []);
        assert.deepEqual((await store.loadSession('second', projectRoot)).state.activePaths, ['saved']);
        assert.equal(new Set(registered).size, 5);
        await owner.dispose();
        assert.deepEqual(counts(), base);
        assert.deepEqual(subscriptions(), [0, 0]);
    }
});

test('uses the native provider contract and defers bodies until get()', async () => {
    const providers: SkillProvider[] = [];
    const agent = scopedAgent(value => {
        providers.push(value);
    });
    const rootContext = { skills: { list: async (_options: { cwd: string; signal?: AbortSignal }) => [] as GlobalSkill[] } };
    const store = new RouterStore(path.join(testTempDir(), `dsh-router-skills-${randomUUID()}`));
    registerSkillsProvider(agent, rootContext, projectRoot, store);
    const provider = providers[0];
    assert.ok(provider);
    const result = await provider.list({ signal: new AbortController().signal });
    assert.equal(result.complete, true);
    const skill = result.candidates.find(({ name }) => name === 'review');
    assert.ok(skill);
    assert.ok(skill.locator);
    assert.equal(Object.hasOwn(skill, 'content'), false);
    const definition = await provider.get(skill, { signal: new AbortController().signal });
    const content = definition?.content;
    assert.ok(content);
    assert.match(content, /Review the supplied diff/);
});

test('does not deliver a pending skill body after its provider was unloaded', async () => {
    const owner = new AbortController();
    const providers: SkillProvider[] = [];
    const scope = scopedAgent(provider => providers.push(provider), owner.signal);
    const list = vi.fn(async (): Promise<GlobalSkill[]> => []);
    const store = new RouterStore(path.join(testTempDir(), `dsh-router-skills-${randomUUID()}`));
    registerSkillsProvider(scope, { skills: { list } }, projectRoot, store);
    const provider = providers[0];
    assert.ok(provider);
    const skill = (await provider.list({})).candidates.find(item => item.name === 'review');
    assert.ok(skill);
    const pending = Promise.withResolvers<GlobalSkill[]>();
    list.mockReturnValueOnce(pending.promise);
    const body = provider.get(skill, {});
    owner.abort(new Error('provider retired'));
    pending.resolve([]);
    await expect(body).rejects.toThrow('provider retired');
});

test('does not shadow a name already visible in the global skill registry', async () => {
    const providers: SkillProvider[] = [];
    const agent = scopedAgent(value => {
        providers.push(value);
    });
    const rootContext = {
        skills: { list: async (_options: { cwd: string; signal?: AbortSignal }) => [{ name: 'review' }] as GlobalSkill[] }
    };
    const store = new RouterStore(path.join(testTempDir(), `dsh-router-skills-${randomUUID()}`));
    registerSkillsProvider(agent, rootContext, projectRoot, store);
    const provider = providers[0];
    assert.ok(provider);
    const result = await provider.list({ signal: new AbortController().signal });
    assert.equal(
        result.candidates.some(({ name }) => name === 'review'),
        false
    );
    assert.equal(
        result.candidates.some(({ name }) => name === 'front-review'),
        true
    );
});
