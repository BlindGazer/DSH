import { randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Context } from '@deepseek-ai/cordis';
import { assert, expect, test, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { discoverProject, projectSkills } from '../src/host/services/discovery.ts';
import * as frontmatter from '../src/host/services/frontmatter.ts';
import * as router from '../src/host/services/plugin.ts';
import { registerSkillsProvider } from '../src/host/services/skillsProvider.ts';
import { RouterStore } from '../src/host/services/store.ts';
import { DEFAULT_PROJECT_SETTINGS, ROOTS_CONTEXT } from '../src/shared/index.ts';

interface SkillCandidate {
    name: string;
    invocation?: { modelInvocable: boolean; userInvocable: boolean } | undefined;
    locator: { name: string; sourcePath: string };
}

interface SkillDefinition {
    content: string | undefined;
}

interface SkillProvider {
    name: string;
    list(options: {
        signal?: AbortSignal;
        cwd?: string;
        host?: string;
    }): Promise<{ complete: boolean; candidates: readonly SkillCandidate[] }>;
    get(candidate: SkillCandidate, options: { signal?: AbortSignal; cwd?: string; host?: string }): Promise<SkillDefinition | undefined>;
}

interface GlobalSkill {
    name: string;
    provider?: string;
    path?: string;
}

const projectRoot = fileURLToPath(new URL('../examples/demo-project', import.meta.url));

function scopedAgent(setProvider: (provider: SkillProvider) => void, signal = new AbortController().signal, invalidate = () => {}) {
    return {
        skills: {
            registerProvider(create: (control: { signal: AbortSignal; invalidate: () => void }) => SkillProvider) {
                setProvider(create({ signal, invalidate }));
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
        assert.equal(registered.length, 12);
        expect(registered.filter(label => label === `context:${ROOTS_CONTEXT}`)).toHaveLength(2);
        const first = (await store.loadSession('first', projectRoot)).state;
        assert.equal(first.createdAt, 2);
        assert.deepEqual(first.activePaths, []);
        assert.deepEqual((await store.loadSession('second', projectRoot)).state.activePaths, ['saved']);
        assert.equal(new Set(registered).size, 6);
        await owner.dispose();
        assert.deepEqual(counts(), base);
        assert.deepEqual(subscriptions(), [0, 0]);
    }
});

async function fixture() {
    const root = await mkdtemp(path.join(testTempDir(), 'router-skill-'));
    const store = new RouterStore(path.join(root, 'data'));
    const put = async (name: string, text: string) => {
        const file = path.join(root, name);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, text);
    };
    const skill = (name: string, flags = '') => put(name, `---\ndescription: ${name}\n${flags}---\nContent of ${name}`);
    await put('agents/dsh/agents-router.json', '{"areas":{"front":{"path":["src/"]}}}');
    await mkdir(path.join(root, 'agents/front'));
    const providers: SkillProvider[] = [];
    registerSkillsProvider(
        scopedAgent(value => providers.push(value)),
        { skills: { snapshot: async () => ({ complete: true, skills: [{ name: 'front-review' }, { name: 'native' }] }) } },
        root,
        store
    );
    const provider = providers[0];
    assert.ok(provider);
    return { root, store, skill, put, provider, dispose: () => rm(root, { recursive: true, force: true }) };
}

test.for(['strict', 'merge', 'fallback'] as const)(
    'excludes skill and command targets before combining sources in %s',
    async (discoveryMode, { onTestFinished }) => {
        const { root, skill, put, dispose } = await fixture();
        onTestFinished(dispose);
        await skill('.claude/skills/deploy/SKILL.md');
        await skill('.claude/commands/ops/install.md');
        await skill('.cursor/skills/view/SKILL.md');
        await skill('agents/skills/ok/SKILL.md');
        await put('.claude/CLAUDE.md', 'excluded');
        await put('.claude/rules/a.md', 'excluded');
        await put('agents/rules/main.md', 'public');
        await symlink(path.join(root, '.claude/skills/deploy'), path.join(root, 'agents/skills/alias'), 'junction');
        await symlink(path.join(root, '.claude/commands'), path.join(root, 'agents/skills/commands'), 'junction');
        const snapshot = await discoverProject(root, { ...DEFAULT_PROJECT_SETTINGS, discoveryMode, redirectInstructionDirectories: true });
        expect(snapshot.skills.map(s => s.name)).toEqual(['ok']);
        expect(snapshot.rules.map(s => s.content)).toEqual(['public']);
        expect(snapshot.diagnostics).toEqual([]);
    }
);

test('keeps native exclusions when the absolute source disappears', async ({ onTestFinished }) => {
    const { root, store, skill, dispose, provider } = await fixture();
    onTestFinished(dispose);
    const source = path.join(root, 'shared');
    await rename(path.join(root, 'agents'), source);
    const settings = {
        ...DEFAULT_PROJECT_SETTINGS,
        resolverMode: 'absolute',
        instructionsRoot: source,
        redirectInstructionDirectories: true,
        instructionDirectoryNames: ['.agents', '.cursor']
    };
    await store.saveProjectSettings(root, settings);
    await skill('shared/skills/native/SKILL.md');
    await skill('shared/skills/public/SKILL.md');
    expect((await provider.list({})).candidates.map(c => c.name)).toEqual(['public']);
    const providers: SkillProvider[] = [];
    registerSkillsProvider(
        scopedAgent(p => providers.push(p)),
        {
            skills: {
                snapshot: async options => ({
                    complete: true,
                    skills: options.cwd ? [{ name: 'hidden', source: 'project-agents' }] : []
                })
            }
        },
        root,
        store
    );
    const scoped = providers[0];
    assert.ok(scoped);
    const before = (await scoped.list({})).candidates;
    const hidden = before.find(c => c.name === 'hidden');
    const visible = before.find(c => c.name === 'public');
    assert.ok(hidden && visible);
    expect(hidden.invocation).toEqual({ modelInvocable: false, userInvocable: false });
    const away = path.join(root, 'away');
    await rename(source, away);
    expect((await scoped.list({})).candidates).toEqual([hidden]);
    expect(await scoped.get(hidden, {})).toBeUndefined();
    expect(await scoped.get(visible, {})).toBeUndefined();
    await rename(away, source);
    expect((await scoped.get(visible, {}))?.content).toContain('shared/skills/public');
    await skill('.cursor/skills/private/SKILL.md');
    await mkdir(path.join(source, 'skills/private'));
    await link(path.join(root, '.cursor/skills/private/SKILL.md'), path.join(source, 'skills/private/SKILL.md'));
    expect((await provider.list({})).candidates.map(c => c.name)).toEqual(['public']);
});

test('never overlays a different working project or a remote host with the initial project', async ({ onTestFinished }) => {
    const { root, skill, provider, dispose } = await fixture();
    onTestFinished(dispose);
    await skill('agents/skills/native/SKILL.md');
    const [active] = (await provider.list({ cwd: path.join(root, 'agents') })).candidates;
    assert.ok(active);
    const nested = path.join(root, 'vendor', 'beta');
    await mkdir(path.join(nested, '.git'), { recursive: true });
    await mkdir(path.join(nested, 'src'));
    for (const options of [{ cwd: testTempDir() }, { cwd: root, host: 'remote' }, { cwd: path.join(nested, 'src') }]) {
        expect((await provider.list(options)).candidates).toEqual([]);
        expect(await provider.get(active, options)).toBeUndefined();
    }
});

test('a vendor pointing into an unconfigured agents area does not acquire priority', async ({ onTestFinished }) => {
    const { root, skill, provider, dispose } = await fixture();
    onTestFinished(dispose);
    await skill('agents/shared/native/SKILL.md');
    await mkdir(path.join(root, '.cursor/skills'), { recursive: true });
    await symlink(path.join(root, 'agents/shared/native'), path.join(root, '.cursor/skills/native'), 'junction');
    expect((await provider.list({})).candidates).toEqual([]);
});

test('priority follows the agents discovery root, not an alias target', async ({ onTestFinished }) => {
    const { root, skill, provider, dispose } = await fixture();
    onTestFinished(dispose);
    await skill('shared/native/SKILL.md');
    await mkdir(path.join(root, 'agents/skills'));
    await symlink(path.join(root, 'shared/native'), path.join(root, 'agents/skills/native'), 'junction');
    const [active] = (await provider.list({})).candidates;
    assert.ok(active);
    expect((await provider.get(active, {}))?.content).toContain('shared/native');
});

test('does not turn two agents definitions into an arbitrary path-order preference', async ({ onTestFinished }) => {
    const { skill, provider, dispose } = await fixture();
    onTestFinished(dispose);
    await skill('agents/skills/front-review/SKILL.md');
    await skill('agents/front/skills/review/SKILL.md');
    expect((await provider.list({})).candidates).toEqual([]);
});

test('fallback discards the excluded configured root before collecting other sources', async ({ onTestFinished }) => {
    const { root, skill, put, dispose } = await fixture();
    onTestFinished(dispose);
    await put('.claude/dsh/agents-router.json', '{"areas":{}}');
    await skill('.claude/skills/root/SKILL.md');
    await skill('.claude/commands/ops/install.md');
    await skill('.cursor/skills/ok/SKILL.md');
    await put('.claude/CLAUDE.md', 'excluded');
    await put('.claude/rules/a.md', 'excluded');
    await put('.cursor/rules/main.md', 'public');
    const snapshot = await discoverProject(root, {
        ...DEFAULT_PROJECT_SETTINGS,
        discoveryMode: 'fallback',
        instructionsRoot: '.claude',
        redirectInstructionDirectories: true,
        instructionDirectoryNames: ['.claude']
    });
    expect(snapshot.skills.map(s => s.name)).toEqual(['ok']);
    expect(snapshot.rules.map(s => s.content)).toEqual(['public']);
});

test('loads the area winner and rejects obsolete locators, policies and excluded commands', async ({ onTestFinished }) => {
    const { skill, provider, root, store, dispose } = await fixture();
    onTestFinished(dispose);
    const area = 'agents/front/skills/review/SKILL.md';
    await skill(area, 'user-invocable: false\n');
    await skill('.cursor/skills/front-review/SKILL.md');
    await skill('.claude/commands/save.md');
    await skill('.codex/skills/native/SKILL.md');
    const listed = (await provider.list({})).candidates;
    const winner = listed.find(s => s.name === 'front-review');
    const command = listed.find(s => s.name === 'save');
    assert.ok(winner && command);
    expect(winner.locator.sourcePath).toBe(area);
    expect(winner.invocation?.userInvocable).toBe(false);
    expect((await provider.get(winner, {}))?.content).toContain(area);
    expect(listed.some(s => s.name === 'native')).toBe(false);
    await skill(area, 'disable-model-invocation: true\n');
    expect(await provider.get(winner, {})).toBeUndefined();
    await skill(area, 'enabled: false\n');
    expect((await provider.list({})).candidates.some(s => s.name === 'front-review')).toBe(false);
    expect((await store.saveProjectSettings(root, { ...DEFAULT_PROJECT_SETTINGS, redirectInstructionDirectories: true })).saved).toBe(true);
    expect(await provider.get(command, {})).toBeUndefined();
    expect((await provider.list({})).candidates).toEqual([]);
});

test.for(['.claude/skills/vendor/SKILL.md', '.claude/commands/vendor.md'])(
    'does not elect a winner when %s cannot be read',
    async (unavailable, { onTestFinished }) => {
        const { root, skill, provider, dispose } = await fixture();
        onTestFinished(dispose);
        await skill('.cursor/skills/vendor/SKILL.md');
        const [candidate] = (await provider.list({})).candidates;
        assert.ok(candidate);
        await skill(unavailable);
        const original = frontmatter.readSkillMetadata;
        const spy = vi.spyOn(frontmatter, 'readSkillMetadata').mockImplementation(async file => {
            if (file === path.join(root, unavailable)) throw Object.assign(new Error('EACCES: read denied'), { code: 'EACCES' });
            return original(file);
        });
        onTestFinished(() => {
            spy.mockRestore();
        });
        const listed = await provider.list({});
        expect(listed.complete).toBe(false);
        expect(listed.candidates).toEqual([]);
        expect(await provider.get(candidate, {})).toBeUndefined();
    }
);

test('masks excluded native winners and delegates only a permitted replacement in the same preset', async ({ onTestFinished }) => {
    const { root, store, skill, dispose } = await fixture();
    onTestFinished(dispose);
    const settings = { ...DEFAULT_PROJECT_SETTINGS, redirectInstructionDirectories: true, instructionDirectoryNames: ['.agents'] };
    expect((await store.saveProjectSettings(root, settings)).saved).toBe(true);
    await skill('agents/skills/local/SKILL.md');
    await skill('.cursor/skills/vendor/SKILL.md');
    const blocked = ['only', 'global', 'local', 'vendor'].map(name => ({
        name,
        path: path.join(root, '.agents/skills', name, 'SKILL.md'),
        source: 'project-agents',
        provider: 'filesystem',
        description: 'private'
    }));
    const file = path.join(root, 'user/skills/global/SKILL.md');
    const replacement = {
        name: 'global',
        path: file,
        source: 'user-dsh',
        provider: 'filesystem',
        description: 'public',
        resourceBase: { kind: 'directory' as const, path: path.dirname(file) },
        invocation: { userInvocable: true, modelInvocable: false }
    };
    const key = {};
    const get = vi.fn(async (name: string, options: { scope?: object | undefined; cwd?: string | undefined }) => {
        expect(options.scope).toBe(key);
        expect(options.cwd).toBeUndefined();
        expect(name).toBe('global');
        return { ...replacement, content: 'allowed' };
    });
    const providers: SkillProvider[] = [];
    let complete = true;
    const invalidate = vi.fn();
    registerSkillsProvider(
        scopedAgent(p => providers.push(p), undefined, invalidate),
        {
            skills: {
                get,
                snapshot: async options => {
                    expect(options.scope).toBe(key);
                    return {
                        complete,
                        skills: options.cwd
                            ? [...blocked, { name: 'untouched', path: path.join(root, '.dsh/skills/x/SKILL.md') }]
                            : [replacement]
                    };
                }
            }
        },
        root,
        store,
        undefined,
        () => key
    );
    const [provider] = providers;
    assert.ok(provider);
    const list = await provider.list({});
    expect(list.candidates.map(s => s.name).toSorted()).toEqual(['global', 'local', 'only', 'vendor']);
    const candidate = (name: string) => {
        const found = list.candidates.find(item => item.name === name);
        assert.ok(found);
        return found;
    };
    const cwd = path.join(root, 'nested');
    await mkdir(cwd);
    await symlink(path.join(root, 'missing-marker'), path.join(cwd, '.git'), 'junction');
    const nested = await provider.list({ cwd });
    expect(nested.candidates.find(item => item.name === 'only')?.invocation?.modelInvocable).toBe(false);
    const masked = candidate('only');
    expect(masked.invocation).toEqual({ userInvocable: false, modelInvocable: false });
    expect(JSON.stringify(list.candidates)).not.toContain('private');
    expect(await provider.get(masked, {})).toBeUndefined();
    expect(invalidate).not.toHaveBeenCalled();
    await skill('agents/skills/only/SKILL.md');
    expect(await provider.get(masked, {})).toBeUndefined();
    expect(invalidate).toHaveBeenCalledOnce();
    const restored = (await provider.list({})).candidates.find(item => item.name === 'only');
    assert.ok(restored);
    expect((await provider.get(restored, {}))?.content).toContain('agents/skills/only');
    await skill('agents/skills/only/SKILL.md', 'enabled: false\n');
    expect((await provider.get(candidate('local'), {}))?.content).toContain('agents/skills/local');
    const reads = vi.spyOn(frontmatter, 'readSkillMetadata');
    try {
        expect((await provider.get(candidate('vendor'), {}))?.content).toContain('.cursor/skills/vendor');
        expect(reads.mock.calls.filter(([target]) => target === path.join(root, '.cursor/skills/vendor/SKILL.md'))).toHaveLength(1);
    } finally {
        reads.mockRestore();
    }
    expect(get).not.toHaveBeenCalled();
    const delegated = candidate('global');
    expect(delegated.invocation).toEqual(replacement.invocation);
    expect((await provider.get(delegated, {}))?.content).toBe('allowed');
    expect(get).toHaveBeenCalledTimes(1);
    complete = false;
    const partial = await provider.list({});
    expect(partial.complete).toBe(false);
    expect(partial.candidates.find(s => s.name === 'only')?.invocation?.userInvocable).toBe(false);
    expect(await provider.get(delegated, {})).toBeUndefined();
    complete = true;
    expect((await store.saveProjectSettings(root, DEFAULT_PROJECT_SETTINGS)).saved).toBe(true);
    expect(await provider.get(delegated, {})).toBeUndefined();
    expect((await provider.list({})).candidates.map(s => s.name)).toEqual(['local']);
});

test('keeps the native project copy ahead of the user copy when .dsh is excluded', async ({ onTestFinished }) => {
    const { root, store, skill, dispose } = await fixture();
    onTestFinished(dispose);
    const settings = { ...DEFAULT_PROJECT_SETTINGS, redirectInstructionDirectories: true, instructionDirectoryNames: ['.dsh'] };
    await store.saveProjectSettings(root, settings);
    await skill('.agents/skills/alternate.md', 'name: check\n');
    const name = 'check';
    const provider = 'filesystem';
    const invocation = { userInvocable: true, modelInvocable: true };
    const user = { name, provider, invocation, description: 'user', source: 'user-dsh' };
    const blocked = { ...user, description: 'private', source: 'project-dsh' };
    const project = {
        ...user,
        source: 'custom',
        path: path.join(root, '.agents/skills/alternate.md'),
        description: 'project',
        invocation: { ...invocation, modelInvocable: false }
    };
    const get = vi.fn(async () => ({ ...user, content: 'user' }));
    const load = vi.fn(async (item: GlobalSkill) => ({ ...project, name: item.name, content: 'project' }));
    const list = vi.fn(async () => [project]);
    const providers: SkillProvider[] = [];
    registerSkillsProvider(
        scopedAgent(p => providers.push(p)),
        { skills: { get, snapshot: async options => ({ skills: [options.cwd ? blocked : user], complete: true }) } },
        root,
        store,
        undefined,
        undefined,
        async () => ({ list, get: load })
    );
    const [active] = providers;
    assert.ok(active);
    const [first] = (await active.list({})).candidates;
    assert.ok(first);
    expect(first.invocation).toEqual(project.invocation);
    expect(load).not.toHaveBeenCalled();
    expect((await active.get(first, {}))?.content).toBe('project');
    expect(load.mock.calls[0]?.[0]).toBe(project);
    list.mockResolvedValue([]);
    expect(await active.get(first, {})).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
    const [next] = (await active.list({})).candidates;
    assert.ok(next);
    expect((await active.get(next, {}))?.content).toBe('user');
    await store.saveProjectSettings(root, { ...settings, instructionDirectoryNames: ['.dsh', '.agents'] });
    list.mockClear();
    await active.list({});
    expect(list).not.toHaveBeenCalled();
});

test('only supplements unambiguous names absent from the native preset', async ({ onTestFinished }) => {
    const { root, store, skill, dispose } = await fixture();
    onTestFinished(dispose);
    await skill('.cursor/skills/vendor/SKILL.md');
    await skill('.claude/skills/shared/SKILL.md');
    await skill('.codex/skills/shared/SKILL.md');
    const snapshot = await discoverProject(root);
    expect(projectSkills({ ...snapshot, complete: false })).toEqual([]);
    const providers: SkillProvider[] = [];
    const key = {};
    const parent = vi.fn(() => key);
    const native: GlobalSkill[] = [];
    let complete = true;
    registerSkillsProvider(
        scopedAgent(value => providers.push(value)),
        {
            skills: {
                snapshot: async options => {
                    expect(options.scope).toBe(key);
                    return { skills: native, complete };
                }
            }
        },
        root,
        store,
        undefined,
        parent
    );
    const [provider] = providers;
    assert.ok(provider);
    const first = await provider.list({});
    expect(first.candidates.map(item => item.name)).toEqual(['vendor']);
    const [candidate] = first.candidates;
    assert.ok(candidate);
    complete = false;
    expect(await provider.list({})).toEqual({ candidates: [], complete: false });
    expect(await provider.get(candidate, {})).toBeUndefined();
    complete = true;
    native.push({ name: 'vendor' });
    expect(await provider.get(candidate, {})).toBeUndefined();
    expect((await provider.list({})).candidates).toEqual([]);
    expect(parent).toHaveBeenCalledTimes(5);
});

test('uses the native provider contract and defers bodies until get()', async () => {
    const providers: SkillProvider[] = [];
    const agent = scopedAgent(value => {
        providers.push(value);
    });
    const rootContext = { skills: { snapshot: async () => ({ complete: true, skills: [] }) } };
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
    const definition = await provider.get(skill, {
        signal: new AbortController().signal
    });
    const content = definition?.content;
    assert.ok(content);
    assert.match(content, /Review the supplied diff/);
});

test('does not deliver a pending skill body after its provider was unloaded', async () => {
    const owner = new AbortController();
    const providers: SkillProvider[] = [];
    const scope = scopedAgent(provider => providers.push(provider), owner.signal);
    const store = new RouterStore(path.join(testTempDir(), `dsh-router-skills-${randomUUID()}`));
    registerSkillsProvider(scope, { skills: { snapshot: async () => ({ complete: true, skills: [] }) } }, projectRoot, store);
    const provider = providers[0];
    assert.ok(provider);
    const skill = (await provider.list({})).candidates.find(item => item.name === 'review');
    assert.ok(skill);
    const pending = Promise.withResolvers<Awaited<ReturnType<RouterStore['loadProjectSettings']>>>();
    const started = Promise.withResolvers<void>();
    vi.spyOn(store, 'loadProjectSettings').mockImplementationOnce(() => {
        started.resolve();
        return pending.promise;
    });
    const body = provider.get(skill, {});
    await started.promise;
    owner.abort(new Error('provider retired'));
    pending.resolve({ settings: DEFAULT_PROJECT_SETTINGS, warning: undefined });
    await expect(body).rejects.toThrow('provider retired');
});

test('publishes the agents skill in the session even when a global name exists', async () => {
    const providers: SkillProvider[] = [];
    const agent = scopedAgent(value => {
        providers.push(value);
    });
    const rootContext = {
        skills: { snapshot: async () => ({ complete: true, skills: [{ name: 'review' }] }) }
    };
    const store = new RouterStore(path.join(testTempDir(), `dsh-router-skills-${randomUUID()}`));
    registerSkillsProvider(agent, rootContext, projectRoot, store);
    const provider = providers[0];
    assert.ok(provider);
    const result = await provider.list({ signal: new AbortController().signal });
    const review = result.candidates.find(({ name }) => name === 'review');
    assert.ok(review);
    expect((await provider.get(review, {}))?.content).toContain('Review the supplied diff');
    assert.equal(
        result.candidates.some(({ name }) => name === 'front-review'),
        true
    );
});

test.each(['relative', 'absolute'] as const)('%s loads current linked skill body by name and rejects duplicates', async resolverMode => {
    const tempRoot = await mkdtemp(path.join(testTempDir(), 'dsh-linked-skills-'));
    try {
        const workspace = path.join(tempRoot, 'workspace');
        const source = path.join(resolverMode === 'relative' ? workspace : tempRoot, 'instructions');
        const target = path.join(tempRoot, 'external');
        await mkdir(workspace);
        await mkdir(path.join(source, 'skills'), { recursive: true });
        await mkdir(target);
        const body = path.join(target, 'SKILL.md');
        await writeFile(body, '---\ndescription: Linked skill\n---\nInitial body');
        await symlink(target, path.join(source, 'skills', 'example'), process.platform === 'win32' ? 'junction' : 'dir');
        const store = new RouterStore(path.join(tempRoot, 'settings'));
        assert.equal(
            (
                await store.saveProjectSettings(workspace, {
                    resolverMode,
                    instructionsRoot: resolverMode === 'relative' ? 'instructions' : source,
                    discoveryMode: 'merge'
                })
            ).saved,
            true
        );
        const providers: SkillProvider[] = [];
        const agent = scopedAgent(provider => {
            providers.push(provider);
        });
        registerSkillsProvider(agent, { skills: { snapshot: async () => ({ complete: true, skills: [] }) } }, workspace, store);
        const provider = providers[0];
        assert.ok(provider);
        const candidate = (await provider.list({})).candidates.find(skill => skill.name === 'example');
        assert.ok(candidate);
        await writeFile(body, '---\ndescription: Linked skill\n---\nCurrent [link](src/components/)');
        assert.equal((await provider.get(candidate, {}))?.content, 'Current [link](src/components/)');

        const duplicate = path.join(workspace, '.cursor', 'skills', 'example');
        await mkdir(duplicate, { recursive: true });
        await writeFile(path.join(duplicate, 'SKILL.md'), '---\ndescription: Duplicate skill\n---\nOther copy');
        assert.equal(await provider.get(candidate, {}), undefined);
        assert.deepEqual((await provider.list({})).candidates, []);
    } finally {
        await rm(tempRoot, { recursive: true, force: true });
    }
});
