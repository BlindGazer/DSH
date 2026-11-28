import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, test } from 'vitest';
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

function scopedAgent(setProvider: (provider: SkillProvider) => void) {
    return {
        ctx: {
            async inject(
                services: readonly string[],
                apply: (scope: {
                    skills: {
                        registerProvider: (create: (control: { signal: AbortSignal; invalidate: () => void }) => SkillProvider) => void;
                    };
                }) => void
            ) {
                assert.deepEqual(services, ['skills']);
                apply({
                    skills: {
                        registerProvider: create => {
                            setProvider(
                                create({
                                    signal: new AbortController().signal,
                                    invalidate: () => {}
                                })
                            );
                        }
                    }
                });
            }
        }
    };
}

test('uses the native provider contract and defers bodies until get()', async () => {
    const providers: SkillProvider[] = [];
    const agent = scopedAgent(value => {
        providers.push(value);
    });
    const rootContext = {
        skills: {
            list: async (_options: { cwd: string; signal?: AbortSignal }) => [] as GlobalSkill[]
        }
    };
    const store = new RouterStore(path.join(tmpdir(), `dsh-router-skills-${randomUUID()}`));
    await registerSkillsProvider(agent, rootContext, projectRoot, store);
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

test('does not shadow a name already visible in the global skill registry', async () => {
    const providers: SkillProvider[] = [];
    const agent = scopedAgent(value => {
        providers.push(value);
    });
    const rootContext = {
        skills: {
            list: async (_options: { cwd: string; signal?: AbortSignal }) => [{ name: 'review' }] as GlobalSkill[]
        }
    };
    const store = new RouterStore(path.join(tmpdir(), `dsh-router-skills-${randomUUID()}`));
    await registerSkillsProvider(agent, rootContext, projectRoot, store);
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

test.each(['relative', 'absolute'] as const)('%s loads current linked skill body by name and rejects duplicates', async resolverMode => {
    const fixture = await mkdtemp(path.join(tmpdir(), 'dsh-linked-skills-'));
    try {
        const workspace = path.join(fixture, 'workspace');
        const source = path.join(resolverMode === 'relative' ? workspace : fixture, 'instructions');
        const target = path.join(fixture, 'external');
        await mkdir(workspace);
        await mkdir(path.join(source, 'skills'), { recursive: true });
        await mkdir(target);
        const body = path.join(target, 'SKILL.md');
        await writeFile(body, '---\ndescription: Linked skill\n---\nInitial body');
        await symlink(target, path.join(source, 'skills', 'example'), process.platform === 'win32' ? 'junction' : 'dir');
        const store = new RouterStore(path.join(fixture, 'settings'));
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
        await registerSkillsProvider(agent, { skills: { list: async () => [] } }, workspace, store);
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
        await rm(fixture, { recursive: true, force: true });
    }
});
