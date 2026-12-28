import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { GitHub } from './github-release.ts';
import { verifyAttempt } from './release-attempt.ts';
import { checkOutput } from './release-project/check-output.ts';
import { createTemporary } from './temporary.ts';

interface Step {
    name: string;
    id?: string;
    uses?: string;
    run?: string;
    shell?: string;
    if?: string;
    with?: Record<string, string>;
    env?: Record<string, string>;
    'continue-on-error'?: boolean;
}

interface Job extends Step {
    concurrency?: { group: string; queue: string };
    needs?: string | string[];
    permissions: Record<string, string>;
    outputs?: Record<string, string>;
    steps: Step[];
}

interface Graph {
    name: string;
    'run-name': string;
    on: { pull_request_target: { branches: string[]; types: string[] } };
    concurrency?: Job['concurrency'];
    permissions: Record<string, string>;
    jobs: Record<'analysis' | 'build' | 'tests' | 'packages' | 'pack' | 'publish' | 'cleanup', Job>;
}

function config<T>(file: string): T {
    return parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
}
const directory = '../.github/workflows/';
const preview = config<Graph & { jobs: Record<'metadata' | 'description' | 'version', Job> }>(`${directory}pr-validation.yml`);
const stable = config<Graph & { jobs: { plan: Job } }>(`${directory}release.yml`);
const action = (stage: string) => config<{ runs: { using: string; steps: Step[] } }>(`./release-${stage}/action.yml`).runs;
const needs = (job: Job) => [job.needs ?? []].flat().toSorted();
const writers = { group: 'dsh-releases', queue: 'max' };
const expression = (path: string) => `\${{ ${path} }}`;
const attemptKey = `${expression('github.run_id')}-${expression('github.run_attempt')}`;
const buildName = `build-${attemptKey}`;
const archiveName = `packages-${attemptKey}`;
const token = expression('github.token');

function single(steps: Step[], uses: string) {
    const found = steps.filter(step => step.uses?.split('@')[0] === uses);
    if (found.length !== 1 || !found[0]) throw new Error(`Нужно ровно одно действие ${uses}`);
    return found[0];
}

function checkStep(step: Step) {
    expect(step.name).toMatch(/[а-яё]/i);
    expect(step.name).not.toMatch(/\bPR\b|\$\{\{|[0-9a-f]{12}|pull_request|workflow_run/);
    expect(step['continue-on-error']).toBeUndefined();
    if (step.uses) expect(step.uses).toMatch(/^(?:\.\/scripts\/release-(?:project|pack)|[\w/-]+@[a-f0-9]{40})$/);
    expect(step.run ?? '').not.toMatch(/\$\{\{\s*(?:github\.event|inputs\.)|\beval\b|git (?:restore|checkout)\b/);
    expect(step.with?.['allow-unsafe-pr-checkout']).toBeUndefined();
    if (step.uses?.startsWith('actions/setup-node@')) expect(step.with?.['package-manager-cache']).toBe(false);
}

test('только два разрешённых пути, нет запуска по метке, изменению текста, push или завершению другого процесса', () => {
    expect(
        readdirSync(new URL(directory, import.meta.url))
            .filter(f => /\.ya?ml$/.test(f))
            .toSorted()
    ).toEqual(['pr-validation.yml', 'release.yml']);
    expect(preview.name).toBe('Pre-release');
    expect(preview['run-name']).toBe(expression('github.event.pull_request.head.ref'));
    expect(stable.name).toBe('Release');
    expect(stable['run-name']).toBe('main');
    expect(preview.on).toEqual({ pull_request_target: { branches: ['main'], types: ['opened', 'reopened', 'synchronize'] } });
    expect(stable.on).toEqual({ pull_request_target: { branches: ['main'], types: ['closed'] } });
    const select = (type: string, base: string) =>
        [preview, stable]
            .filter(flow => {
                const event = flow.on.pull_request_target;
                return event.branches.includes(base) && event.types.includes(type);
            })
            .map(flow => flow.name);
    for (const event of ['opened', 'synchronize', 'reopened']) expect(select(event, 'main')).toEqual(['Pre-release']);
    for (const event of ['labeled', 'unlabeled', 'edited', 'completed']) expect(select(event, 'main')).toEqual([]);
    expect(select('closed', 'main')).toEqual(['Release']);
    expect(select('opened', 'other')).toEqual([]);
    expect(select('closed', 'other')).toEqual([]);
    expect(preview.concurrency).toBeUndefined();
    expect(stable.concurrency).toEqual({ group: 'dsh-stable-release', queue: 'max' });
});

test('проверка актуальности предшествует отмене и всем зависимым операциям', () => {
    const { metadata, version, description, analysis, build, pack, publish, cleanup } = preview.jobs;
    expect(metadata.permissions).toEqual({ contents: 'read', 'pull-requests': 'read', actions: 'write' });
    expect(metadata.steps.map(s => s.run).filter(Boolean)).toEqual(['node scripts/pr-context.ts metadata']);
    expect(metadata.steps.at(-1)?.id).toBe('select');
    for (const key of ['current', 'project', 'internal', 'publish', 'head', 'tools', 'skip', 'attempt'])
        expect(metadata.outputs?.[key]).toBe(expression(`steps.select.outputs.${key}`));
    for (const job of [description, version, analysis, build]) expect(needs(job)).toEqual(['metadata']);
    expect(description.permissions).toEqual({ contents: 'read', actions: 'read', 'pull-requests': 'write' });
    expect(description.if).toBe("needs.metadata.outputs.current == 'true' && needs.metadata.outputs.internal == 'true'");
    expect(description.steps.at(-1)?.run).toBe('node scripts/pr-description.ts');
    for (const job of [analysis, build])
        expect(job.if).toBe("needs.metadata.outputs.current == 'true' && needs.metadata.outputs.project == 'true'");
    for (const job of [version, pack, publish])
        expect(job.if).toBe("needs.metadata.outputs.current == 'true' && needs.metadata.outputs.publish == 'true'");
    for (const job of [description, version, publish, cleanup]) {
        for (const key of ['TOOLS', 'ATTEMPT', 'PROJECT', 'INTERNAL', 'PUBLISH', 'SKIP'])
            expect(job.env?.[key]).toBe(expression(`needs.metadata.outputs.${key.toLowerCase()}`));
        expect(job.env?.HEAD_SHA).toBe(expression('needs.metadata.outputs.head'));
    }
    expect(version.steps.at(-1)?.run).toBe('node scripts/pr-context.ts version');
    expect(publish.steps.at(-1)?.env).toEqual({
        GH_TOKEN: token,
        VERSION: expression('needs.version.outputs.version'),
        STABLE: expression('needs.version.outputs.stable')
    });
    expect(publish.steps.at(-1)?.run).toBe('node scripts/pr-preview.ts');
    expect(cleanup.steps.at(-1)?.run).toBe('node scripts/pr-context.ts cleanup');
    expect(needs(cleanup)).toContain('publish');
    expect(cleanup.if).toContain(
        "!cancelled() && needs.metadata.result == 'success' && needs.metadata.outputs.current == 'true' && needs.metadata.outputs.internal == 'true'"
    );
    expect(cleanup.if).not.toContain('needs.publish.result');
});

test('закрытие без слияния, сторонний источник и намеренный пропуск исключают весь стабильный граф', () => {
    const { plan, analysis, build, pack, publish, cleanup } = stable.jobs;
    expect(plan.if).toBe(
        "github.event.pull_request.merged == true && github.event.pull_request.head.repo.full_name == github.repository && (startsWith(github.event.pull_request.head.ref, 'feature/') || startsWith(github.event.pull_request.head.ref, 'bugfix/')) && !contains(github.event.pull_request.labels.*.name, 'release:skip')"
    );
    const index = plan.steps.findIndex(step => step.id === 'select');
    expect(plan.steps[index]?.run).toBe('node scripts/stable.ts select');
    expect(plan.steps.at(-1)?.run).toBe('node scripts/stable.ts plan');
    for (const step of plan.steps.slice(index + 1)) expect(step.if).toBe("steps.select.outputs.project == 'true'");
    for (const job of [analysis, build, pack, publish]) expect(job.if).toBe("needs.plan.outputs.published == 'false'");
    expect(needs(cleanup)).toEqual(['pack', 'plan', 'publish']);
    expect(cleanup.if).toBe(
        "!cancelled() && needs.plan.result == 'success' && needs.plan.outputs.project == 'true' && needs.plan.outputs.tools != ''"
    );
    expect(cleanup.steps[1]?.id).toBe('runtime');
    expect(cleanup.env?.TOOLS).toBe(expression('needs.plan.outputs.tools'));
    for (const step of cleanup.steps.slice(2, -1))
        expect(step.if?.replaceAll(/\s+/g, ' ')).toBe(
            "(needs.plan.outputs.published == 'true' && needs.pack.result == 'skipped' && needs.publish.result == 'skipped') || (needs.plan.outputs.published == 'false' && needs.pack.result == 'success' && needs.publish.result == 'success')"
        );
    expect(cleanup.steps.at(-1)?.if).toBe(expression("!cancelled() && steps.runtime.outcome == 'success'"));
    expect(publish.steps.at(-1)?.run).toBe('node scripts/stable.ts publish');
    expect(cleanup.steps.slice(-2).map(s => s.run)).toEqual(['node scripts/stable.ts cleanup', 'node scripts/pr-cleanup.ts sweep']);
    expect(cleanup.steps.at(-2)?.env?.RELEASE_ID).toContain('needs.publish.outputs.release_id');
    expect(cleanup.steps.at(-2)?.env?.RELEASE_ID).toContain('needs.plan.outputs.release_id');
});

for (const flow of [preview, stable])
    describe(flow.name, () => {
        const isStable = flow === stable;
        const parent = isStable ? 'plan' : 'metadata';
        const ref = isStable ? 'needs.plan.outputs.sha' : 'needs.metadata.outputs.head';
        const jobs: Record<string, Job> = flow.jobs;
        const { analysis, build, tests, packages, pack, publish } = flow.jobs;
        test('короткие имена, доверенные инструменты, права и очередь записи', () => {
            expect(flow.permissions).toEqual({});
            expect(Object.fromEntries(Object.entries(jobs).map(([id, job]) => [id, job.name]))).toStrictEqual({
                ...(isStable
                    ? { plan: 'Расчёт версии' }
                    : { metadata: 'Проверка изменений', description: 'Обновление описания', version: 'Расчёт версии' }),
                analysis: 'Статические проверки',
                build: 'Сборка',
                tests: 'Тесты',
                packages: 'Проверка пакетов',
                pack: 'Упаковка',
                publish: 'Публикация',
                cleanup: 'Очистка'
            });
            for (const [id, job] of Object.entries(jobs)) {
                expect(job.uses).toBeUndefined();
                expect(job['continue-on-error']).toBeUndefined();
                expect(job.concurrency).toEqual(['metadata', 'description', 'publish', 'cleanup'].includes(id) ? writers : undefined);
                const checkout = single(job.steps, 'actions/checkout');
                expect(job.steps[0]).toBe(checkout);
                expect(checkout.with).toEqual({
                    ref: isStable ? (id === 'plan' ? 'main' : expression('needs.plan.outputs.tools')) : expression('github.sha'),
                    'persist-credentials': false,
                    'fetch-depth': 0
                });
                for (const step of job.steps) checkStep(step);
                if (['publish', 'cleanup'].includes(id)) expect(job.permissions.contents).toBe('write');
                else if (!['metadata', 'description'].includes(id)) expect(Object.values(job.permissions)).not.toContain('write');
            }
        });

        test('статика и сборка независимы; тесты, проверки и упаковка используют одну сборку', () => {
            expect(needs(analysis)).toEqual([parent]);
            expect(needs(build)).toEqual([parent]);
            for (const job of [tests, packages]) expect(needs(job)).toEqual([parent, 'build'].toSorted());
            expect(build.outputs?.artifact).toBe(buildName);
            for (const [job, task] of [
                [analysis, 'check'],
                [build, 'build'],
                [tests, 'test'],
                [packages, 'verify']
            ] as const) {
                expect(job.permissions).toEqual({ contents: 'read' });
                const step = single(job.steps, './scripts/release-project');
                expect(step.with).toEqual({
                    task,
                    sha: expression(ref),
                    tools: expression(`needs.${parent}.outputs.tools`),
                    ...(task === 'check' ? {} : { artifact: task === 'build' ? buildName : expression('needs.build.outputs.artifact') })
                });
            }
            for (const job of [analysis, packages]) expect(job.steps.at(-1)?.run).toContain('GITHUB_STEP_SUMMARY');
            expect(needs(pack)).toEqual(
                [...(isStable ? ['plan'] : ['metadata', 'description', 'version']), 'analysis', 'build', 'tests', 'packages'].toSorted()
            );
            expect(pack.permissions).toEqual({ contents: 'read', actions: 'read' });
            expect(single(pack.steps, './scripts/release-pack').with).toEqual({
                sha: expression(ref),
                artifact: expression('needs.build.outputs.artifact'),
                version: expression(`needs.${isStable ? 'plan' : 'version'}.outputs.version`)
            });
            expect(needs(publish)).toContain('pack');
            expect(publish.permissions).toEqual({ contents: 'write', actions: 'read', 'pull-requests': 'read' });
            const gate = publish.steps.findIndex(s => s.run === 'node scripts/release-attempt.ts');
            expect(publish.steps[gate]?.env?.GH_TOKEN).toBe(token);
            const download = single(publish.steps, 'actions/download-artifact');
            expect(publish.steps.indexOf(download)).toBeGreaterThan(gate);
            expect(download.with).toEqual({
                name: archiveName,
                path: expression('runner.temp') + (isStable ? '/stable-archives' : '/archives')
            });
        });

        test('нельзя публиковать части разных попыток даже при сохранённом успехе зависимостей', async () => {
            const filename = isStable ? 'release.yml' : 'pr-validation.yml';
            const run = {
                id: 45,
                run_attempt: 3,
                workflow_id: 77,
                event: 'pull_request_target',
                status: 'in_progress',
                conclusion: null,
                repository: { full_name: 'org/project' },
                head_sha: 'a'.repeat(40),
                path: `.github/workflows/${filename}`
            };
            const complete = Object.entries(jobs)
                .filter(([key]) => !['cleanup', 'publish'].includes(key))
                .map(([, job]) => ({
                    name: job.name,
                    run_id: run.id,
                    run_attempt: 3,
                    head_sha: run.head_sha,
                    status: 'completed',
                    conclusion: 'success' as string | null
                }));
            const verify = (items: typeof complete, expected = run, total = items.length, stage: 'pack' | 'publish' = 'publish') =>
                verifyAttempt(
                    new GitHub('org/project', 'test', async url => {
                        const path = String(url).split('/project/')[1];
                        if (path === `actions/workflows/${filename}`) return Response.json({ id: 77 });
                        if (path === 'actions/runs/45') return Response.json(expected);
                        expect(path).toBe('actions/runs/45/attempts/3/jobs?per_page=100');
                        return Response.json({ total_count: total, jobs: items });
                    }),
                    45,
                    3,
                    run.head_sha,
                    isStable,
                    stage
                );
            await expect(verify(complete)).resolves.toBeUndefined();
            const beforePack = complete.filter(job => job.name !== 'Упаковка');
            await expect(verify(beforePack, run, beforePack.length, 'pack')).resolves.toBeUndefined();
            const queued = { ...run, status: 'queued' };
            const running = {
                name: 'Публикация',
                run_id: run.id,
                run_attempt: 3,
                head_sha: run.head_sha,
                status: 'in_progress',
                conclusion: null
            };
            await expect(verify(complete, queued)).rejects.toThrow();
            await expect(verify([...complete, running], queued)).resolves.toBeUndefined();
            await expect(verify([...complete, { ...running, run_attempt: 2 }], queued)).rejects.toThrow();
            const packing = [...beforePack, { ...running, name: 'Упаковка' }];
            await expect(verify(packing, queued, packing.length, 'pack')).resolves.toBeUndefined();
            for (const required of beforePack) {
                const mixed = beforePack.map(job => (job === required ? { ...job, run_attempt: 2 } : job));
                await expect(verify(mixed, run, mixed.length, 'pack')).rejects.toThrow(required.name);
            }
            for (const job of complete) {
                const others = complete.filter(row => row !== job);
                await expect(verify(others)).rejects.toThrow(job.name);
                for (const change of [
                    { run_attempt: 2 },
                    { run_id: 46 },
                    { head_sha: 'b'.repeat(40) },
                    ...['failure', 'cancelled', 'skipped'].map(conclusion => ({ conclusion }))
                ]) {
                    await expect(verify([...others, { ...job, ...change }])).rejects.toThrow(job.name);
                }
                await expect(verify([...complete, job])).rejects.toThrow(job.name);
            }
            for (const change of [
                { path: 'other.yml' },
                { status: 'completed' },
                { event: 'push' },
                { run_attempt: 2 },
                { workflow_id: 76 }
            ])
                await expect(verify(complete, { ...run, ...change })).rejects.toThrow();
            await expect(verify(complete, run, 123)).rejects.toThrow();
        });
    });

test('изолированная сборка передаёт скрытые модули, а упаковка не запускает исходники', () => {
    const project = action('project');
    const pack = action('pack');
    for (const composite of [project, pack]) {
        expect(composite.using).toBe('composite');
        for (const step of composite.steps) {
            checkStep(step);
            if (step.run) expect(step.shell).toBe('bash');
        }
    }
    expect(project.steps.map(step => step.run)).toContain('node scripts/release-project/isolate.ts run');
    expect(single(project.steps, 'actions/upload-artifact').with).toMatchObject({
        name: expression('inputs.artifact'),
        'include-hidden-files': true,
        'if-no-files-found': 'error'
    });
    expect(single(pack.steps, 'actions/download-artifact').with?.name).toBe(expression('inputs.artifact'));
    expect(pack.steps[1]).toMatchObject({ run: 'node scripts/release-attempt.ts pack', env: { GH_TOKEN: token } });
    expect(single(pack.steps, 'actions/upload-artifact').with).toEqual({
        name: archiveName,
        path: 'artifacts/release/*.tgz',
        'if-no-files-found': 'error'
    });
    expect(pack.steps.map(step => step.run).join('\n')).toContain('node scripts/pack-release.ts');
});

test.each(['.env', 'client.js.map', 'secret.pem'])('не передаёт %s в составе внутренней сборки', file => {
    using tmp = createTemporary('tests');
    const lib = join(tmp.path, 'packages', 'dsh-core', 'lib', 'nested');
    mkdirSync(lib, { recursive: true });
    writeFileSync(join(lib, '.client.js'), 'export {};');
    checkOutput(tmp.path);
    writeFileSync(join(lib, file), '');
    expect(() => checkOutput(tmp.path)).toThrow(/Нельзя передать/);
});
