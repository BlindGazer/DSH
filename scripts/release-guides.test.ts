import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { GitHub } from './github-release.ts';
import { ReleaseLedger } from './release-ledger.ts';
import { renderNotes } from './release-notes.ts';
import { selectRelease } from './release-queue.ts';
import { recoveryEvent } from './release-recovery.ts';
import { nextVersion, previewVersion, releaseType } from './release-version.ts';
import { releaseQueue } from './stable.ts';

const text = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const guides = ['docs/Versioning.md', 'docs/Versioning_EN.md'].map(text);
const example = (guide: string) => guide.split('```markdown\n')[1]?.split('\n```')[0];

describe('Примеры в инструкциях по выпуску', () => {
    test.each(['docs/Versioning.md', 'docs/Versioning_EN.md'])(
        'порядок сборки, проверки при внедрении и запуск исправления описания: %s',
        file => {
            const guide = text(file);
            const commands = [
                'pnpm install --frozen-lockfile',
                'pnpm version:sync --check',
                'pnpm check',
                'pnpm build',
                'pnpm test',
                'pnpm verify'
            ];
            const preparation = guide.split('\n').find(line => line.includes('`pnpm version:sync --check`')) ?? '';
            expect([...preparation.matchAll(/`(pnpm [^`]+)`/g)].map(match => match[1])).toEqual(commands);
            const pr = parse(text('.github/workflows/pr-validation.yml'));
            const build = parse(text('.github/workflows/build-packages.yml'));
            for (const job of [pr.jobs.metadata, pr.jobs.verify, build.jobs.analysis, build.jobs.build, build.jobs.pack])
                expect(guide).toContain(`\`${job.name.split(' [')[0]}\``);
            expect(guide).toContain('`merge_group`');
            const event = pr.jobs.description.if.match(/github.event_name == '([^']+)'/)?.[1];
            expect(event).toBe('pull_request_target');
            expect(guide).toContain(`PR #N: ${event}`);
        }
    );
    test('пустой первый запуск на границе внедрения не требует записи в main или создания журнала', async () => {
        const repository = 'example/repo';
        const base = 'c'.repeat(40);
        const api = new GitHub(repository, 'fixture', async (url, init) => {
            expect(init?.method).toBe('GET');
            const path = new URL(String(url)).pathname.slice(`/repos/${repository}`.length);
            if (!path) return Response.json({ full_name: repository, default_branch: 'main' });
            if (path === '/git/ref/heads/main') return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: base } });
            if (path === '/activity' || path === '/git/matching-refs/heads/dsh-release-ledger') return Response.json([]);
            throw new Error(`Неожиданный запрос ${path}`);
        });
        const ledger = new ReleaseLedger(api, base);
        const queue = await releaseQueue(api, base, ledger);
        expect(await selectRelease(queue)).toBeUndefined();
    });
    test('одинаковый пример заметок на двух языках принимает настоящий генератор', () => {
        const fragment = example(guides[0] ?? '');
        if (!fragment) throw new Error('Нет примера заметок');
        expect(example(guides[1] ?? '')).toBe(fragment);
        expect(renderNotes([{ path: 'docs/changes/example.md', content: Buffer.from(fragment) }])).toContain('## English');
    });
    test.each(['README.md', 'docs/README_EN.md', 'docs/Versioning.md', 'docs/Versioning_EN.md'])('адреса установки: %s', file => {
        const guide = text(file);
        for (const ref of ['latest/download', 'download/1.1.2', 'download/pr-8'])
            expect(guide).toContain(`https://github.com/BlindGazer/DSH/releases/${ref}/dsh-agents-router.tgz`);
        expect(guide).not.toContain('versions-support-v');
    });
    test.each(['docs/Versioning.md', 'docs/Versioning_EN.md'])('номер и ручное восстановление: %s', async file => {
        const guide = text(file);
        const json = guide.match(/`(\{"number":42,.*?\})`/)?.[1];
        if (!json) throw new Error('Нет примера ручной сверки');
        const actor = 'owner';
        const api = new GitHub('example/repo', 'fixture', async () => Response.json({ permission: 'admin', user: { login: actor } }));
        const recovery = json.replace('<40 hex>', 'a'.repeat(40)).replace('<40 hex>', 'b'.repeat(40));
        const event = await recoveryEvent(
            api,
            {
                ref: 'refs/heads/main',
                repository: { full_name: api.repository, default_branch: 'main' },
                sender: { login: actor },
                inputs: { recovery }
            },
            actor,
            actor
        );
        if (!event) throw new Error('Пример не восстанавливает событие');
        expect(nextVersion('1.1.2', releaseType(event.labels))).toBe('1.2.0');
        expect(guide).toContain(previewVersion('1.1.2', [], 8, 42, 1));
    });
});
