import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { renderNotes } from './release-notes.ts';

const text = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const guides = ['docs/Versioning.md', 'docs/Versioning_EN.md'];
const example = (guide: string) => guide.split('```markdown\n')[1]?.split('\n```')[0];

describe('Примеры в инструкциях по выпуску', () => {
    test.each(guides)('порядок сборки и выбор запуска для повтора: %s', file => {
        const guide = text(file);
        const preparation = guide.split('\n').find(line => line.includes('`pnpm version:sync --check`')) ?? '';
        expect([...preparation.matchAll(/`(pnpm [^`]+)`/g)].map(match => match[1])).toEqual([
            'pnpm install --frozen-lockfile',
            'pnpm version:sync --check',
            'pnpm check',
            'pnpm build',
            'pnpm test',
            'pnpm verify'
        ]);
        const pr = parse(text('.github/workflows/pr-validation.yml'));
        const stable = parse(text('.github/workflows/release.yml'));
        expect(pr.jobs.description.if).toContain("github.event_name == 'pull_request_target'");
        expect(guide).toContain('`PR #N: pull_request_target`');
        expect(guide).toContain(`**${stable.name}**`);
        for (const job of Object.values<{ name: string }>({ ...pr.jobs, ...stable.jobs })) expect(guide).toContain(`**${job.name}**`);
        for (const action of ['project', 'pack']) expect(guide).toContain(`(../scripts/release-${action}/action.yml)`);
        expect(guide).toContain('20%');
        expect(guide).toContain('/re-run-workflows-and-jobs');
        expect(guide).toContain('`merge_commit_sha`');
        expect(guide).toContain('`Workflows: write`');
        expect(guide).toContain('`merge_group`');
        expect(guide).not.toMatch(/DSH_RELEASE_BASE_SHA|dsh-release-ledger|journal\.json|workflow_dispatch|release-queue\.yml/);
    });

    test('одинаковый пример заметок на двух языках принимает настоящий генератор', () => {
        const [ru, en] = guides.map(file => example(text(file)));
        if (!ru) throw new Error('Нет примера заметок');
        expect(en).toBe(ru);
        expect(renderNotes([{ path: 'docs/changes/example.md', content: Buffer.from(ru) }])).toContain('## English');
    });

    test.each(['README.md', 'docs/README_EN.md', ...guides])('адреса установки: %s', file => {
        const guide = text(file);
        for (const ref of ['latest/download', 'download/1.1.2', 'download/dsh-0.4.0'])
            expect(guide).toContain(`https://github.com/BlindGazer/DSH/releases/${ref}/dsh-agents-router.tgz`);
        expect(guide).toContain('https://github.com/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-openai-hub.tgz');
        expect(guide).toContain('`1.1.3-dsh-0.4.0`');
        expect(guide).not.toMatch(/versions-support-v|\/download\/pr-|\d+\.\d+\.\d+-pr\./);
    });

    test.each(guides)('версия исходников, метки, ветки и переход PR #10: %s', file => {
        const guide = text(file);
        expect(guide).toContain('`origin/main`');
        expect(guide).toContain('`patch`: `1.1.3`');
        expect(guide).toContain('| `release:minor` | `1.2.0` |');
        expect(guide).toContain('| `release:major` | `2.0.0` |');
        expect(guide).toContain('| `release:skip` |');
        expect(guide).toContain('| `feature/DSH-0.4.0` | `dsh-0.4.0` | `1.1.3-dsh-0.4.0` |');
        expect(guide).toContain('| `feature/dsh-unused-code` | `dsh-unused-code` | `1.1.3-dsh-unused-code` |');
        expect(guide).toContain('| `bugfix/router` | `router` | `1.1.3-router` |');
        expect(guide).toMatch(/PR #10.*`pr-10`.*`dsh-0\.4\.0`.*dsh-openai-hub\.tgz.*`pr-10`/);
    });
});
