import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import { GitHub } from './github-release.ts';
import * as changes from './pr-changes.ts';
import { closedEvent, mainHistory, planStable } from './stable-release.ts';

const repository = 'example/repo';
const anchor = 'a'.repeat(40),
    before = 'b'.repeat(40),
    after = 'c'.repeat(40);
const pr = {
    number: 8,
    base: { ref: 'main', repo: { full_name: repository } },
    merged: true,
    state: 'closed',
    labels: [{ name: 'release:minor' }],
    merge_commit_sha: after
};
const event = { action: 'closed', number: 8, pull_request: pr, repository: { full_name: repository, default_branch: 'main' } };

describe('Подтверждение прямого слияния перед сборкой', () => {
    test.each([
        ['docs', 'docs/guide.md\0'],
        ['scripts', 'scripts/stable.ts\0'],
        ['skip', 'package.json\0'],
        ['mixed', 'package.json\0scripts/stable.ts\0']
    ] as const)('до обращения за номером и архивами: %s', async (scenario, paths) => {
        const input = { number: 8, repository, after, labels: scenario === 'skip' ? [{ name: 'release:skip' }] : [] };
        const pull = { ...pr, base: { ...pr.base, sha: after }, head: { sha: anchor }, merged_at: '2026-01-01T12:00:00Z' };
        const api = new GitHub(repository, 'fixture', async url => {
            const path = new URL(String(url)).pathname;
            if (path.endsWith('/git/ref/heads/main'))
                return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: after } });
            if (path.endsWith('/activity'))
                return Response.json([{ id: 8, ref: 'refs/heads/main', before, after, activity_type: 'pr_merge' }]);
            if (path.endsWith(`/commits/${after}/pulls`)) return Response.json([pull]);
            if (path.endsWith('/pulls/8')) return Response.json(pull);
            throw new Error(`Неожиданный запрос ${path}`);
        });
        using select = vi.spyOn(changes, 'selectChanges').mockReturnValue(changes.classifyPaths(Buffer.from(paths)));
        if (scenario === 'mixed') await expect(planStable(api, input, after)).rejects.toThrow(/отдельным PR/);
        else await expect(planStable(api, input, after)).resolves.toBeUndefined();
        expect(select).toHaveBeenCalledWith(before, after, process.cwd());
    });
    test('пропускает push, закрытие, другую базу и не доверяет чужому событию', () => {
        expect(closedEvent(repository, event)).toMatchObject({ number: 8, repository, after, labels: pr.labels });
        expect(closedEvent(repository, { ...event, action: 'edited' })).toBeUndefined();
        const push = { repository: event.repository, ref: 'refs/heads/main', after };
        expect(closedEvent(repository, push)).toBeUndefined();
        expect(closedEvent(repository, { ...event, pull_request: { ...pr, merged: false } })).toBeUndefined();
        expect(closedEvent(repository, { ...event, pull_request: { ...pr, base: { ...pr.base, ref: 'other' } } })).toBeUndefined();
        expect(() => closedEvent('fork/repo', event)).toThrow();
        expect(() => closedEvent(repository, { ...event, number: 12 })).toThrow();
        expect(() => closedEvent(repository, { ...event, pull_request: { ...pr, merge_commit_sha: null } })).toThrow();
    });
    test.each(['ok', 'gap', 'cycle', 'foreign'])(
        'читает документированные курсоры истории без подстановки чужого URL: %s',
        async scenario => {
            const pages: string[] = [];
            const api = new GitHub(repository, 'fixture', async url => {
                const u = new URL(String(url));
                expect(u.origin).toBe('https://api.github.com');
                if (u.pathname.endsWith('/git/ref/heads/main'))
                    return Response.json({ ref: 'refs/heads/main', object: { sha: after, type: 'commit' } });
                if (u.pathname === '/repos/example/repo') return Response.json({ default_branch: 'main', full_name: repository });
                expect(u.pathname).toBe('/repos/example/repo/activity');
                expect(u.searchParams.get('ref')).toBe('refs/heads/main');
                pages.push(u.href);
                if (pages.length > 2) throw new Error('Пропущен повтор курсора');
                const link = `<https://${scenario === 'foreign' ? 'other.invalid' : 'api.github.com'}/repositories/42/activity?after=next%2B2>; rel="next"`;
                if (!u.searchParams.has('after'))
                    return Response.json([{ id: 2, before, after, ref: 'refs/heads/main', activity_type: 'pr_merge' }], {
                        headers: { link }
                    });
                expect(u.searchParams.get('after')).toBe('next+2');
                return Response.json(
                    scenario === 'ok' ? [{ id: 1, before: anchor, after: before, ref: 'refs/heads/main', activity_type: 'push' }] : [],
                    { headers: scenario === 'cycle' ? { link } : {} }
                );
            });
            if (scenario === 'ok') expect((await mainHistory(api, after, before)).map(row => row.id)).toEqual([1, 2]);
            else await expect(mainHistory(api, after, before)).rejects.toThrow();
            expect(pages.length).toBe(scenario === 'foreign' ? 1 : 2);
        }
    );
    test('доверенный обработчик не реагирует на push и не передаёт право записи сборке', () => {
        const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'));
        expect(workflow.on.pull_request_target).toEqual({ types: ['closed'], branches: ['main'] });
        expect(workflow.on.push).toBeUndefined();
        expect(workflow.permissions).toEqual({});
        expect(workflow.concurrency).toEqual({ group: 'dsh-stable-release', queue: 'max' });
        const { plan, verify, publish } = workflow.jobs;
        expect(Object.keys(workflow.jobs)).toEqual(['plan', 'verify', 'publish']);
        expect(plan.if).toBe('github.event.pull_request.merged == true');
        expect(plan.permissions).toEqual({ contents: 'read', 'pull-requests': 'read' });
        expect(plan.steps[0].with).toEqual({ ref: 'main', 'fetch-depth': 0, 'persist-credentials': false });
        expect(plan.steps.at(-1).run).toBe('node scripts/stable.ts plan');
        expect(verify.uses).toBe('./.github/workflows/build-packages.yml');
        expect(verify.permissions).toEqual({ contents: 'read' });
        expect(verify.needs).toBe('plan');
        expect(verify.if).toBe("needs.plan.outputs.published == 'false'");
        expect(verify.with).toEqual({
            sha: `\${{ needs.plan.outputs.sha }}`,
            tools: `\${{ needs.plan.outputs.tools }}`,
            version: `\${{ needs.plan.outputs.version }}`,
            publish: true
        });
        expect(publish.needs).toEqual(['plan', 'verify']);
        expect(publish.if).toContain("needs.plan.result == 'success'");
        expect(publish.if).toContain("needs.plan.outputs.published == 'true' && needs.verify.result == 'skipped'");
        expect(publish.if).toContain("needs.plan.outputs.published == 'false' && needs.verify.result == 'success'");
        expect(publish.permissions).toEqual({ contents: 'write', 'pull-requests': 'read' });
        expect(publish.concurrency).toEqual({ group: 'dsh-releases', queue: 'max' });
        expect(publish.steps[0]).toEqual(plan.steps[0]);
        expect(publish.steps[1].run).toContain('git rev-parse HEAD');
        expect(publish.env.TOOLS).toBe(verify.with.tools);
        expect(publish.steps.at(-1).run).toBe('node scripts/stable.ts publish');
        const download = publish.steps.find((step: { uses?: string }) => step.uses?.startsWith('actions/download-artifact@'));
        expect(download.with.name).toBe(`\${{ needs.verify.outputs.artifact }}`);
        expect(download.if).toBe(verify.if);
    });
});
