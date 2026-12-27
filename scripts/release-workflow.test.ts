import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { getReleaseViolation } from './release-content-policy.ts';
import { createTemporary } from './temporary.ts';

interface Step {
    id?: string;
    name: string;
    uses?: string;
    run?: string;
    with?: Record<string, string>;
    env?: Record<string, string>;
    if?: string;
    'continue-on-error'?: boolean | string;
}

interface Job extends Step {
    concurrency?: { group: string; queue?: string };
    needs?: string | string[];
    permissions?: Record<string, string>;
    outputs?: Record<string, string>;
    steps: Step[];
}

interface Workflow<Key extends string> {
    name: string;
    'run-name'?: string;
    on: { pull_request?: { types: string[]; branches: string[] }; workflow_call?: { outputs: { artifact: { value: string } } } };
    permissions: Record<string, string>;
    jobs: Record<Key, Job>;
}

function config<T>(path: string): T {
    return parse(readFileSync(new URL(`../.github/${path}`, import.meta.url), 'utf8'));
}

const pr = () => config<Workflow<'metadata' | 'verify' | 'description'>>('workflows/pr-validation.yml');
const packages = () => config<Workflow<'analysis' | 'build' | 'pack'>>('workflows/build-packages.yml');
const head = `\${{github.event.pull_request.head.sha}}`;
const merge = `\${{github.sha}}`;
const compact = (value?: string) => value?.replaceAll(/\$\{\{\s*(.*?)\s*\}\}/g, `\${{$1}}`);
const needs = (job: Job) => [job.needs ?? []].flat().toSorted();
const command = (step: Step) => step.run?.trim().replaceAll(/\s+/g, ' ') ?? step.uses?.split('@')[0];

function operations(job: Job) {
    const commands = job.steps.map(command);
    const install = 'pnpm install --frozen-lockfile';
    expect(commands.slice(0, 4)).toEqual([
        'actions/checkout',
        'actions/setup-node',
        'test "$(git rev-parse HEAD)" = "$TOOLS" git merge-base --is-ancestor "$SOURCE" HEAD git checkout --detach "$SOURCE"',
        'pnpm/action-setup'
    ]);
    expect(job.steps[2]?.env).toEqual({
        SOURCE: `\${{ inputs.sha }}`,
        TOOLS: `\${{ inputs.tools }}`
    });
    expect(commands.filter(name => name === install)).toHaveLength(1);
    return commands.slice(commands.indexOf(install) + 1);
}

function action(steps: Step[], name: string) {
    const matches = steps.filter(step => command(step) === name);
    expect(matches, name).toHaveLength(1);
    return matches[0]?.with;
}

describe('Проверка PR и сборка пакетов', () => {
    test('при расхождении инструментов берёт только данные из коммита PR', () => {
        using dir = createTemporary('tests');
        const cwd = dir.path;
        const git = (...args: string[]) =>
            execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
                cwd,
                encoding: 'utf8'
            }).trim();
        git('init', '--template=', '-q', '-b', 'main');
        mkdirSync(join(cwd, 'scripts'));
        mkdirSync(join(cwd, 'packages'));
        for (const branch of ['main', 'topic']) {
            if (branch === 'topic') git('switch', '-qc', branch);
            writeFileSync(join(cwd, 'scripts/pack-release.ts'), branch === 'main' ? `console.log('main')` : `throw Error('PR')`);
            writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: branch, type: 'module' }));
            writeFileSync(join(cwd, 'packages/input'), branch);
            git('add', '-A');
            git('commit', '-qm', branch);
        }
        git('switch', '-q', 'main');
        const restore = packages().jobs.pack.steps.find(step => step.run?.startsWith('git restore'))?.run;
        if (!restore) throw new Error('Нет команды получения пакетов');
        git(...restore.replace('"$SOURCE"', git('rev-parse', 'topic')).split(' ').slice(1));
        expect(readFileSync(join(cwd, 'packages/input'), 'utf8')).toBe('topic');
        expect(execFileSync(process.execPath, ['scripts/pack-release.ts'], { cwd, encoding: 'utf8' }).trim()).toBe('main');
    });
    test('не запускает прежнюю публикацию при прямом push', () => {
        for (const file of readdirSync(new URL('../.github/workflows/', import.meta.url)).filter(name => /\.ya?ml$/.test(name))) {
            const { on } = config<{ on: string | string[] | Record<string, object> }>(`workflows/${file}`);
            expect(typeof on === 'string' || Array.isArray(on) ? on : Object.keys(on), file).not.toContain('push');
        }
    });

    test('проверяет предлагаемое слияние и коммит PR до вызова общей сборки', () => {
        const { on, jobs } = pr();
        expect(Object.keys(on)).toEqual(['pull_request', 'pull_request_target']);
        expect(on.pull_request?.branches).toEqual(['main']);
        expect(on.pull_request?.types).toEqual(
            expect.arrayContaining(['opened', 'reopened', 'synchronize', 'edited', 'labeled', 'unlabeled'])
        );
        const { metadata, verify } = jobs;
        expect(metadata.if).toBe("github.event_name == 'pull_request'");
        expect(verify.if?.trim()).toBe("!cancelled() && github.event_name == 'pull_request' && needs.metadata.outputs.project != 'false'");
        expect(metadata.outputs?.project).toBe(`\${{ steps.changes.outputs.project }}`);
        const selection = metadata.steps.find(step => step.id === 'changes')?.run;
        expect(selection).toContain('node scripts/pr-changes.ts');
        expect(selection).toContain('git diff --quiet --no-renames --ignore-submodules=none "$BASE_SHA...$HEAD_SHA"');
        expect(selection).not.toContain(':(exclude)packages');
        expect(metadata.steps.find(step => step.env?.TOOLING)?.run).toContain(
            '"$TOOLING" != false && ( "$RELEASE_TYPE" != skip || "$PROJECT" != false )'
        );
        expect(metadata.steps.map(command).join(' ')).not.toContain('pnpm');
        expect(metadata.steps.find(step => step.id === 'previous')?.if).toBe(
            "steps.changes.outputs.project == 'true' && steps.release.outputs.type != 'skip'"
        );
        expect(verify.with?.publish).toBe(`\${{ needs.metadata.result == 'success' && needs.metadata.outputs.publish == 'true' }}`);
        const checkout = action(metadata.steps, 'actions/checkout');
        expect(compact(checkout?.ref)).toBe(merge);
        const depth = Number(checkout?.['fetch-depth']);
        expect(depth).toBe(0);
        const checks = metadata.steps.flatMap(step => {
            const env: Record<string, string> = { GITHUB_SHA: merge, ...metadata.env, ...step.env };
            return (step.run ?? '').split('\n').map(line =>
                line
                    .trim()
                    .replaceAll(/\s+/g, ' ')
                    .replaceAll(/"?\$\{?(\w+)\}?"?/g, (_, key: string) => compact(env[key]) ?? '')
            );
        });
        expect(checks).toContain('node scripts/release-version.ts');
        expect(metadata.steps.find(step => step.id === 'release')?.run).toBe('node scripts/release-version.ts');
        expect(checks.join('\n')).not.toContain('check-stable');
        const versions = 'node scripts/version-sync.ts --check';
        const base = `\${{github.event.pull_request.base.sha}}`;
        const checkoutBase = checks.indexOf(`git checkout --detach ${base}`);
        expect(checkoutBase).toBeGreaterThanOrEqual(0);
        expect(checks.indexOf('node scripts/pr-changes.ts')).toBeGreaterThan(checkoutBase);
        expect(checks.indexOf('node scripts/release-version.ts')).toBeGreaterThan(checkoutBase);
        expect(checks.indexOf(versions)).toBeGreaterThan(checks.indexOf(`for sha in ${merge} ${head}; do`));
        const type = `\${{steps.release.outputs.type}}`;
        const notes = checks.indexOf(`node scripts/release-notes.ts ${base} ${merge} ${head} ${type}`);
        expect(notes).toBeGreaterThan(checks.indexOf('node scripts/release-version.ts'));
        expect(notes).toBeLessThan(checks.indexOf(versions));
        expect(needs(verify)).toEqual(['metadata']);
        expect(verify.uses).toBe('./.github/workflows/build-packages.yml');
        expect(compact(verify.with?.sha)).toBe(head);
        expect(compact(verify.with?.tools)).toBe(base);
    });

    test('собирает только переданный коммит без прав записи', () => {
        const workflow = packages();
        expect(Object.keys(workflow.on)).toEqual(['workflow_call']);
        expect(workflow.on.workflow_call).toMatchObject({ inputs: { sha: { required: true, type: 'string' } } });
        for (const source of [pr(), workflow]) {
            expect(source.permissions).toEqual({ contents: 'read' });
            for (const [id, job] of Object.entries<Job>(source.jobs)) {
                if (id !== 'description') expect(job.permissions ?? source.permissions).toEqual({ contents: 'read' });
            }
        }
        for (const job of [workflow.jobs.analysis, workflow.jobs.build]) {
            expect(action(job.steps, 'actions/checkout')).toMatchObject({
                ref: `\${{ inputs.version && 'main' || inputs.sha }}`,
                'fetch-depth': `\${{ inputs.version && '0' || '1' }}`
            });
        }
        const pack = workflow.jobs.pack.steps;
        expect(action(pack, 'actions/checkout')).toMatchObject({ ref: 'main', 'fetch-depth': 0 });
        expect(pack[1]?.env).toEqual({ TOOLS: `\${{ inputs.tools }}` });
        expect(pack[1]?.run).toBe('test "$(git rev-parse HEAD)" = "$TOOLS"');
        const install = pack.findIndex(step => step.run === 'pnpm --filter @kalex/dsh-plugins install --ignore-scripts --frozen-lockfile');
        expect(install).toBeGreaterThan(1);
        expect(pack[install + 1]?.env).toEqual({ SOURCE: `\${{ inputs.sha }}` });
        expect(pack[install + 1]?.run).toBe('git restore --source="$SOURCE" --staged --worktree -- packages package.json');
        expect(pack.map(command).join(' ')).not.toContain('git checkout');
    });

    test('подготовка не требует наличия новых локальных действий в старой ветке PR', () => {
        for (const { steps } of Object.values(packages().jobs)) {
            expect(steps.some(step => step.uses?.startsWith('./'))).toBe(false);
            expect(action(steps, 'actions/checkout')?.['persist-credentials']).toBe(false);
            expect(action(steps, 'actions/setup-node')?.['node-version']).toBe('26.x');
            expect(action(steps, 'pnpm/action-setup')?.version).toBe('latest-12');
        }
    });

    test('анализ и сборка независимы, упаковка требует успеха обеих ветвей', () => {
        const { analysis, build, pack } = packages().jobs;
        expect(analysis.if).toBeUndefined();
        expect(build.if).toBeUndefined();
        expect(pack.if).toBe('inputs.publish');
        expect(build.steps.find(step => command(step) === 'actions/upload-artifact')?.if).toBe('inputs.publish');
        expect(needs(analysis)).toEqual([]);
        expect(needs(build)).toEqual([]);
        expect(needs(pack)).toEqual(['analysis', 'build']);
        expect(operations(analysis).toSorted()).toEqual([
            'node scripts/check.ts --source-only',
            'pnpm lint',
            'pnpm typecheck',
            'pnpm verify:code-sharing'
        ]);
        expect(operations(build)).toEqual([
            'node scripts/version-sync.ts --check',
            'pnpm build',
            'pnpm test',
            'pnpm -r run verify',
            'pnpm verify:tree-shaking',
            'node scripts/verify-release-content.ts',
            'actions/upload-artifact'
        ]);
    });

    test('передаёт библиотеки на проверку состава и сохраняет архивы конкретной попытки', () => {
        const { on, jobs } = packages();
        const { build, pack } = jobs;
        const upload = action(build.steps, 'actions/upload-artifact');
        expect(upload).toMatchObject({ path: 'packages/*/lib/**', 'if-no-files-found': 'error' });
        expect(upload?.name).toBeTruthy();
        expect(compact(build.outputs?.artifact)).toBe(compact(upload?.name));
        expect(pack.steps.slice(-4).map(command)).toEqual([
            'actions/download-artifact',
            'if [[ "$GITHUB_EVENT_NAME" == pull_request ]]; then test -n "$STABLE_TAG" node scripts/prepare-preview.ts else node scripts/version-sync.ts --stable "$VERSION" fi',
            'node scripts/pack-release.ts',
            'actions/upload-artifact'
        ]);
        expect(pack.steps.at(-3)?.env).toEqual({
            STABLE_TAG: `\${{ inputs.stable }}`,
            VERSION: `\${{ inputs.version }}`
        });
        expect(pack.name).toContain(`\${{ inputs.labels }}`);
        expect(pack.name).toContain(`\${{ inputs.tools }}`);
        expect(pr().jobs.verify.with).toMatchObject({
            stable: `\${{ needs.metadata.outputs.stable }}`,
            labels: `\${{ needs.metadata.outputs.labels }}`
        });
        const download = action(pack.steps, 'actions/download-artifact');
        expect(download?.path).toBe('packages');
        expect(compact(download?.name)).toBe(`\${{needs.build.outputs.artifact}}`);
        const archives = action(pack.steps, 'actions/upload-artifact');
        expect(archives).toMatchObject({ path: 'artifacts/release/*.tgz', 'if-no-files-found': 'error' });
        expect(compact(archives?.name)).toBe(`packages-\${{github.run_id}}-\${{github.run_attempt}}`);
        expect(compact(pack.outputs?.artifact)).toBe(compact(archives?.name));
        expect(compact(on.workflow_call?.outputs.artifact.value)).toBe(`\${{jobs.pack.outputs.artifact}}`);
    });

    test('передаёт скрытый модуль из проверенного lib, но не скрытые файлы всего проекта', () => {
        const { build, pack } = packages().jobs;
        expect(getReleaseViolation('dsh-core', 'lib/.client.js', 'export {};')).toBeUndefined();
        expect(getReleaseViolation('dsh-core', 'lib/.client.js.map')).toBeDefined();
        expect(action(build.steps, 'actions/upload-artifact')).toMatchObject({ path: 'packages/*/lib/**', 'include-hidden-files': true });
        expect(action(pack.steps, 'actions/upload-artifact')?.['include-hidden-files']).not.toBe(true);
    });

    test('обновляет описание независимо от сборки, не исполняя код PR с правами записи', () => {
        const workflow = pr();
        expect(workflow.on).toMatchObject({ pull_request_target: workflow.on.pull_request });
        expect(compact(workflow['run-name'])).toBe(`PR #\${{github.event.number}}: \${{github.event_name}}`);
        const job = workflow.jobs.description;
        expect(needs(job)).toEqual([]);
        expect(job.if?.replaceAll(/\s+/g, ' ').trim()).toBe(
            "github.event_name == 'pull_request_target' && github.event.pull_request.head.repo.full_name == github.repository"
        );
        expect(job.permissions).toEqual({ contents: 'read', actions: 'read', 'pull-requests': 'write' });
        expect(job.concurrency).toEqual({ group: `pr-description-\${{ github.event.number }}`, queue: 'max' });
        expect(job.steps.map(command)).toEqual(['actions/checkout', 'actions/setup-node', 'node scripts/pr-description.ts']);
        expect(action(job.steps, 'actions/checkout')).toEqual({ ref: `\${{ github.sha }}`, 'persist-credentials': false });
        expect(job.steps.at(-1)?.env).toEqual({ GH_TOKEN: `\${{ github.token }}` });
        for (const step of job.steps) {
            expect(step.if).toBeUndefined();
            expect(step['continue-on-error']).toBeUndefined();
        }
    });

    test('показывает названия процессов, заданий и шагов на русском', () => {
        const names = [pr().name, packages().name];
        for (const job of Object.values({ ...pr().jobs, ...packages().jobs })) {
            names.push(job.name, ...(job.steps ?? []).map(step => step.name));
        }
        for (const name of names) expect(name).toMatch(/[а-яё]/i);
    });

    test('публикует только завершённую проверку из доверенного кода и скачивает именно её архив', () => {
        const publish = config<Workflow<'preview'>>('workflows/pr-preview.yml');
        expect(publish.on).toEqual({ workflow_run: { workflows: [pr().name], types: ['completed'] } });
        const job = publish.jobs.preview;
        expect(job.permissions).toEqual({ actions: 'read', contents: 'write', 'pull-requests': 'read' });
        for (const guard of [
            "workflow_run.event == 'pull_request'",
            "workflow_run.conclusion == 'success'",
            'workflow_run.head_repository.full_name == github.repository'
        ])
            expect(job.if).toContain(guard);
        expect(job.concurrency).toEqual({ group: 'dsh-releases', queue: 'max' });
        expect(action(job.steps, 'actions/checkout')).toEqual({
            ref: `\${{ github.sha }}`,
            'fetch-depth': 0,
            'persist-credentials': false
        });
        const selection = job.steps.findIndex(step => step.id === 'select');
        expect(selection).toBe(2);
        expect(job.steps[selection]?.run).toBe('node scripts/pr-preview.ts select');
        for (const step of job.steps.slice(selection + 1)) expect(step.if).toBe("steps.select.outputs.publish == 'true'");
        const download = action(job.steps, 'actions/download-artifact');
        expect(download).toEqual({
            'github-token': `\${{ github.token }}`,
            'run-id': `\${{ github.event.workflow_run.id }}`,
            name: `packages-\${{ github.event.workflow_run.id }}-\${{ github.event.workflow_run.run_attempt }}`,
            path: `\${{ runner.temp }}/archives`
        });
        expect(job.steps.slice(job.steps.findIndex(step => command(step) === 'actions/download-artifact')).map(command)).toEqual([
            'actions/download-artifact',
            'node scripts/pr-preview.ts'
        ]);
        expect(job.steps.flatMap(step => step.run ?? []).join(' ')).not.toMatch(/\b(build|pack|eval|source)\b/);
    });

    test('очищает отдельно без сборки, включая уход с main, под той же блокировкой', () => {
        const cleanup = config<Workflow<'cleanup'>>('workflows/pr-cleanup.yml');
        expect(cleanup.on).toEqual({ pull_request_target: { types: ['closed', 'edited'] } });
        const job = cleanup.jobs.cleanup;
        expect(job.if).toContain("changes.base.ref.from == 'main'");
        expect(job.permissions).toEqual({ contents: 'write', 'pull-requests': 'read' });
        expect(job.concurrency).toEqual({ group: 'dsh-releases', queue: 'max' });
        expect(action(job.steps, 'actions/checkout')).toEqual({ ref: 'main', 'persist-credentials': false });
        expect(job.steps.map(command)).toEqual(['actions/checkout', 'actions/setup-node', 'node scripts/pr-cleanup.ts']);
    });

    test.each(['metadata', 'verify', 'analysis', 'build', 'pack'] as const)('%s: ошибка блокирует зависимые операции', id => {
        const jobs = { ...pr().jobs, ...packages().jobs };
        const stages = [jobs[id], ...(jobs[id].steps ?? [])];
        // В Actions неявный success() действует, пока его не заменили проверкой статуса.
        for (const stage of stages) {
            expect(stage['continue-on-error'] ?? false, stage.name).toBe(false);
            const condition = stage.if?.trim().replace(/^\$\{\{\s*|\s*\}\}$/g, '') ?? 'success()';
            if (id === 'verify') {
                expect(condition).toContain('!cancelled()');
                expect(jobs.verify.with?.publish).toContain("needs.metadata.result == 'success'");
            } else if (id === 'metadata' && stage === jobs[id]) {
                expect(condition).toBe("github.event_name == 'pull_request'");
            } else if (id === 'metadata' && stage.if) {
                expect(condition).toMatch(/^steps.changes.outputs.project == 'true'( && steps.release.outputs.type != 'skip')?$/);
            } else if ((id === 'pack' && stage === jobs.pack) || (id === 'build' && command(stage) === 'actions/upload-artifact')) {
                expect(condition).toBe('inputs.publish');
            } else if (command(stage)?.includes('git merge-base --is-ancestor')) {
                expect(condition).toBe("inputs.version != ''");
            } else if (id === 'build' && command(stage) === 'node scripts/version-sync.ts --check') {
                expect(condition).toBe("github.event_name != 'pull_request'");
            } else expect(condition, stage.name).toMatch(/^success\s*\(\s*\)$/i);
        }
    });
});
