import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { verifiedJobs } from './preview-run.ts';
import { getReleaseViolation } from './release-content-policy.ts';
import { checkOutput } from './release-project/check-output.ts';
import { labelDigest } from './release-version.ts';
import { createTemporary } from './temporary.ts';

interface Step {
    id?: string;
    name: string;
    uses?: string;
    run?: string;
    shell?: string;
    with?: Record<string, string>;
    env?: Record<string, string>;
    if?: string;
    'working-directory'?: string;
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
    on: { pull_request?: { types: string[]; branches: string[] } };
    permissions: Record<string, string>;
    jobs: Record<Key, Job>;
}

function config<T>(path: string): T {
    return parse(readFileSync(new URL(`../.github/${path}`, import.meta.url), 'utf8'));
}

const shared = ['analysis', 'build', 'tests', 'packages', 'pack'] as const;
type Shared = (typeof shared)[number];
const pr = () => config<Workflow<'metadata' | Shared | 'description'>>('workflows/pr-validation.yml');
const stable = () => config<Workflow<'plan' | Shared | 'publish' | 'cleanup'>>('workflows/release.yml');
const composite = (stage: 'project' | 'pack') =>
    config<{ runs: { using: string; steps: Step[] } }>(`../scripts/release-${stage}/action.yml`).runs;
const head = `\${{github.event.pull_request.head.sha}}`;
const merge = `\${{github.sha}}`;
const compact = (value?: string) => value?.replaceAll(/\$\{\{\s*(.*?)\s*\}\}/g, `\${{$1}}`);
const needs = (job: Job) => [job.needs ?? []].flat().toSorted();
const command = (step: Step) => step.run?.trim().replaceAll(/\s+/g, ' ') ?? step.uses?.split('@')[0];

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
        const restore = composite('pack')
            .steps.flatMap(step => step.run?.split('\n') ?? [])
            .find(line => line.startsWith('git restore'));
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
        const { metadata, analysis, build, pack } = jobs;
        expect(metadata.if).toBe("github.event_name == 'pull_request'");
        for (const job of [analysis, build]) {
            expect(job.if?.trim()).toBe("!cancelled() && github.event_name == 'pull_request' && needs.metadata.outputs.project != 'false'");
            expect(needs(job)).toEqual(['metadata']);
        }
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
        expect(pack.if).toBe("needs.metadata.outputs.publish == 'true'");
        expect(metadata.steps.at(-1)?.run).toContain('GITHUB_STEP_SUMMARY');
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
        expect(compact(pack.steps.at(-1)?.with?.sha)).toBe(head);
        expect(compact(pack.steps[1]?.env?.TOOLS)).toBe(base);
    });

    test('при ошибке проверки изменений выполняется только итог, разрешение на упаковку не выдаётся', () => {
        const {
            permissions,
            jobs: { metadata, pack }
        } = pr();
        expect(permissions).toEqual({ contents: 'read' });
        expect(metadata.permissions ?? permissions).toEqual({ contents: 'read' });
        for (const stage of [metadata, ...metadata.steps]) expect(stage['continue-on-error']).toBeUndefined();
        for (const step of metadata.steps.slice(0, -1)) {
            if (step.if) expect(step.if).toMatch(/^steps.changes.outputs.project == 'true'( && steps.release.outputs.type != 'skip')?$/);
        }
        expect(metadata.steps.at(-1)?.if).toBe('always()');
        expect(metadata.steps.at(-1)?.run).not.toContain('GITHUB_OUTPUT');
        expect(metadata.steps.at(-1)?.run).toContain('Тесты и проверка пакетов ждут успешной сборки');
        expect(metadata.outputs?.publish).toBe(`\${{ steps.previous.outputs.publish }}`);
        // Без функции проверки статуса GitHub требует успеха всех зависимостей.
        expect(pack.if).not.toMatch(/(?:always|cancelled|failure)\(/i);
        expect(needs(pack)).toContain('metadata');
    });

    test('локальные действия берутся отдельно от исходников старой ветки', () => {
        const project = composite('project').steps;
        expect(project[0]?.run).toContain('git -C tools rev-parse HEAD');
        expect(action(project, 'actions/checkout')).toEqual({
            path: 'project',
            ref: `\${{ github.event_name == 'pull_request' && inputs.sha || 'main' }}`,
            'fetch-depth': `\${{ github.event_name == 'pull_request' && '1' || '0' }}`,
            'persist-credentials': false
        });
        expect(project.map(command)[2]).toBe(
            'test "$(git rev-parse HEAD)" = "$TOOLS" git merge-base --is-ancestor "$SOURCE" HEAD git checkout --detach "$SOURCE"'
        );
        expect(project[2]?.if).toBe("github.event_name != 'pull_request'");
        expect(project[3]?.run).toContain('test -n "$ARTIFACT"');
        expect(project[3]?.run).toContain('git -C project rev-parse HEAD');
        expect(project.at(-1)?.if).toBe("inputs.artifact != 'none'");
        expect(project[2]?.env).toEqual({ SOURCE: `\${{ inputs.sha }}`, TOOLS: `\${{ inputs.tools }}` });
        expect(project.filter(step => step.run?.includes('pnpm install --frozen-lockfile'))).toHaveLength(1);
        expect(project.find(step => step.run?.includes('pnpm install --frozen-lockfile'))?.['working-directory']).toBe('project');
        expect(project[2]?.['working-directory']).toBe('project');
        expect(action(project, 'pnpm/action-setup')?.package_json_file).toBe('project/package.json');
        for (const stage of ['project', 'pack'] as const) {
            const { using, steps } = composite(stage);
            expect(using).toBe('composite');
            expect(action(steps, 'actions/setup-node')?.['node-version']).toBe('26.x');
            expect(action(steps, 'pnpm/action-setup')?.version).toBe('latest-12');
            for (const step of steps) {
                expect(step['continue-on-error']).toBeUndefined();
                expect(step.name).toMatch(/[а-яё]/i);
                if (step.run) expect(step.shell).toBe('bash');
                if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
            }
        }
    });

    test.each(['metadata', 'plan'])('отдельные статусы и одна сборка для тестов, проверки и упаковки: %s', parent => {
        const fromPR = parent === 'metadata';
        const flow = fromPR ? pr() : stable();
        const { analysis, build, tests, packages, pack } = flow.jobs;
        expect(shared.map(key => flow.jobs[key].name)).toEqual(['Статические проверки', 'Сборка', 'Тесты', 'Проверка пакетов', 'Упаковка']);
        const source = fromPR ? head : `\${{needs.plan.outputs.sha}}`;
        const tools = fromPR ? `\${{github.event.pull_request.base.sha}}` : `\${{needs.plan.outputs.tools}}`;
        for (const key of shared) {
            const job = flow.jobs[key];
            expect(job.uses).toBeUndefined();
            expect(job.permissions ?? flow.permissions).toEqual({ contents: 'read' });
            expect(job['continue-on-error']).toBeUndefined();
            const checkout = action(job.steps, 'actions/checkout');
            expect(checkout?.['persist-credentials']).toBe(false);
            for (const step of job.steps) {
                expect(step['continue-on-error']).toBeUndefined();
                if (step.if) {
                    expect(step.run).toContain('GITHUB_STEP_SUMMARY');
                    expect(step.if).toBe('always()');
                }
                if (step.run && !step.if && key !== 'pack') expect(step['working-directory']).toBe('project');
            }
            if (key === 'pack') continue;
            expect(compact(checkout?.ref)).toBe(fromPR ? tools : 'main');
            expect(checkout).toMatchObject({ path: 'tools', 'sparse-checkout': 'scripts/release-project' });
            expect(job.steps[1]?.uses).toBe('./tools/scripts/release-project');
            expect(compact(job.steps[1]?.with?.sha)).toBe(source);
            expect(compact(job.steps[1]?.with?.tools)).toBe(tools);
            if (key === 'tests' || key === 'packages') {
                expect(needs(job)).toEqual(fromPR ? ['build'] : ['build', 'plan']);
                expect(job.if).toBe(fromPR ? "!cancelled() && needs.build.result == 'success'" : undefined);
                expect(compact(job.steps[1]?.with?.artifact)).toBe(`\${{needs.build.outputs.artifact}}`);
            } else {
                expect(needs(job)).toEqual([parent]);
                if (!fromPR) expect(job.if).toBe("needs.plan.outputs.published == 'false'");
            }
        }
        expect(needs(pack)).toEqual([parent, 'analysis', 'build', 'tests', 'packages'].toSorted());
        expect(action(pack.steps, 'actions/checkout')).toMatchObject({ ref: 'main', 'fetch-depth': 0 });
        expect(compact(pack.steps[1]?.env?.TOOLS)).toBe(tools);
        expect(pack.steps[1]?.run).toBe('test "$(git rev-parse HEAD)" = "$TOOLS"');
        expect(pack.steps[2]?.uses).toBe('./scripts/release-pack');
        expect(compact(pack.steps[2]?.with?.sha)).toBe(source);
        expect(compact(pack.steps[2]?.with?.artifact)).toBe(`\${{needs.build.outputs.artifact}}`);
        expect(analysis.steps.slice(2, -1).map(command)).toEqual([
            'node scripts/check.ts --source-only',
            'pnpm typecheck',
            'pnpm lint',
            'pnpm verify:code-sharing'
        ]);
        expect(build.steps.slice(2).map(command)).toEqual([
            ...(fromPR ? [] : ['node scripts/version-sync.ts --check']),
            'pnpm build',
            'node ../tools/scripts/release-project/check-output.ts',
            'actions/upload-artifact'
        ]);
        expect(tests.steps.slice(2).map(command)).toEqual(['pnpm test']);
        expect(packages.steps.slice(2, -1).map(command)).toEqual([
            'pnpm -r run verify',
            'pnpm verify:tree-shaking',
            'node scripts/verify-release-content.ts'
        ]);
        for (const job of [analysis, packages]) expect(job.steps.at(-1)?.run).toContain('job.status');
        const upload = action(build.steps, 'actions/upload-artifact');
        expect(upload).toEqual({
            path: 'project/packages/*/lib/**',
            name: `lib-\${{ github.run_id }}-\${{ github.run_attempt }}`,
            'include-hidden-files': true,
            'if-no-files-found': 'error'
        });
        expect(build.outputs?.artifact).toBe(upload?.name);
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

    test('упаковка меняет только входные данные, передаёт архивы конкретной попытки', () => {
        const pack = composite('pack');
        expect(pack.steps[2]?.run).toBe('pnpm --filter @kalex/dsh-plugins install --ignore-scripts --frozen-lockfile');
        expect(pack.steps[3]?.env?.SOURCE).toBe(`\${{ inputs.sha }}`);
        expect(pack.steps[3]?.run).toContain('git restore --source="$SOURCE" --staged --worktree -- packages package.json');
        expect(pack.steps.map(command).join(' ')).not.toContain('git checkout');
        for (const step of pack.steps) expect(step.if).toBeUndefined();
        expect(pack.steps.slice(-4).map(command)).toEqual([
            'actions/download-artifact',
            'if [[ "$GITHUB_EVENT_NAME" == pull_request ]]; then test -n "$STABLE_TAG" node scripts/prepare-preview.ts else node scripts/version-sync.ts --stable "$VERSION" fi',
            'node scripts/pack-release.ts',
            'actions/upload-artifact'
        ]);
        expect(pack.steps.at(-3)?.env).toEqual({ STABLE_TAG: `\${{ inputs.stable }}`, VERSION: `\${{ inputs.version }}` });
        expect(pr().jobs.pack.steps.at(-1)?.with?.stable).toBe(`\${{ needs.metadata.outputs.stable }}`);
        expect(pr().jobs.metadata.outputs?.labels).toBe(`\${{ steps.release.outputs.labels }}`);
        expect(action(pack.steps, 'actions/download-artifact')).toEqual({ path: 'packages', name: `\${{ inputs.artifact }}` });
        expect(action(composite('project').steps, 'actions/download-artifact')).toEqual({
            name: `\${{ inputs.artifact }}`,
            path: 'project/packages'
        });
        const archives = action(pack.steps, 'actions/upload-artifact');
        expect(archives).toMatchObject({ path: 'artifacts/release/*.tgz', 'if-no-files-found': 'error' });
        expect(compact(archives?.name)).toBe(`packages-\${{github.run_id}}-\${{github.run_attempt}}`);
        expect(compact(stable().jobs.pack.outputs?.artifact)).toBe(compact(archives?.name));
        expect(getReleaseViolation('dsh-core', 'lib/.client.js', 'export {};')).toBeUndefined();
        expect(getReleaseViolation('dsh-core', 'lib/.client.js.map')).toBeDefined();
        expect(archives?.['include-hidden-files']).not.toBe(true);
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

    test('показывает короткие названия заданий без контекста, шаги на русском', () => {
        const preview = config<Workflow<'preview'>>('workflows/pr-preview.yml');
        const cleanup = config<Workflow<'cleanup'>>('workflows/pr-cleanup.yml');
        expect(preview.jobs.preview.name).toBe('Публикация');
        expect(cleanup.jobs.cleanup.name).toBe('Очистка');
        expect(pr().jobs.description.name).toBe('Обновление описания');
        for (const flow of [pr(), stable(), preview, cleanup]) {
            expect(flow.name).toMatch(/[а-яё]/i);
            for (const job of Object.values<Job>(flow.jobs)) {
                expect(job.name).toMatch(/^[А-ЯЁа-яё ]{1,21}$/);
                for (const step of job.steps) expect(step.name).toMatch(/[а-яё]/i);
            }
        }
        for (const key of ['analysis', 'packages'] as const)
            expect(pr().jobs[key].steps.slice(2)).toEqual(stable().jobs[key].steps.slice(2));
    });

    test('издатель распознаёт фактические подписи графа и шаг сверки базы', () => {
        const run = { id: 120, run_attempt: 3, head_sha: 'a'.repeat(40) };
        const pull = { labels: [{ name: 'release:minor' }], base: { sha: 'b'.repeat(40) } };
        const { metadata, ...rest } = pr().jobs;
        const jobs = [metadata, ...shared.map(key => rest[key])].map(job => ({
            name: job.name,
            conclusion: 'success',
            run_id: run.id,
            run_attempt: run.run_attempt,
            head_sha: run.head_sha,
            steps: job.steps.map(step => ({
                name: step.name
                    .replace(`\${{ needs.metadata.outputs.labels }}`, labelDigest(pull.labels))
                    .replace(`\${{ github.event.pull_request.base.sha }}`, pull.base.sha),
                conclusion: 'success'
            }))
        }));
        expect(verifiedJobs(run, pull, jobs)).toBe(true);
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
});
