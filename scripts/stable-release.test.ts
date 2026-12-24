import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { GitHub } from './github-release.ts';
import { closedEvent, mainHistory } from './stable-release.ts';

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
            if (scenario === 'ok') expect((await mainHistory(api, anchor)).map(row => row.id)).toEqual([1, 2]);
            else await expect(mainHistory(api, anchor)).rejects.toThrow();
            expect(pages.length).toBe(scenario === 'foreign' ? 1 : 2);
        }
    );
    test('доверенный обработчик не реагирует на push и не передаёт право записи сборке', () => {
        const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'));
        expect(workflow.on.pull_request_target).toEqual({ types: ['closed'], branches: ['main'] });
        expect(workflow.on.push).toBeUndefined();
        expect(workflow.permissions).toEqual({});
        expect(workflow.concurrency).toBeUndefined();
        const { register, queue, resume } = workflow.jobs;
        expect(register.if).toContain('github.event.pull_request.merged == true');
        expect(register.if).toContain("github.ref == 'refs/heads/main'");
        expect(register.concurrency).toBeUndefined();
        expect(queue.needs).toBe('register');
        expect(queue.if).toContain('needs.register.outputs.process');
        expect(queue.concurrency).toEqual({ group: 'dsh-stable-release', queue: 'max' });
        expect(queue.uses).toBe('./.github/workflows/release-queue.yml');
        expect(resume.permissions).toEqual({ actions: 'write' });
        expect(resume.needs).toBe('queue');
        expect(resume.if).toContain('needs.queue.outputs.more');
        const worker = parse(readFileSync('.github/workflows/release-queue.yml', 'utf8'));
        expect(Object.keys(worker.on)).toEqual(['workflow_call']);
        const { plan, verify, publish } = worker.jobs;
        expect(plan.permissions).toEqual({ contents: 'write', 'pull-requests': 'read' });
        expect(verify.uses).toBe('./.github/workflows/build-packages.yml');
        expect(verify.permissions).toEqual({ contents: 'read' });
        expect(verify.needs).toBe('plan');
        expect(verify.if).toContain('needs.plan.outputs.snapshot');
        expect(publish.needs).toEqual(['plan', 'verify']);
        expect(publish.permissions.contents).toBe('write');
        const download = publish.steps.find((step: { uses?: string }) => step.uses?.startsWith('actions/download-artifact@'));
        expect(download.with.name).toBe(`\${{ needs.verify.outputs.artifact }}`);
    });
});
