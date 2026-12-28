import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { renderNotes } from './release-notes.ts';

const text = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const guides = ['docs/Versioning.md', 'docs/Versioning_EN.md'];
const lifecycle = ['docs/Lifecycle.md', 'docs/Lifecycle_EN.md'];
const example = (guide: string) => guide.split('```markdown\n')[1]?.split('\n```')[0];

describe('Примеры в инструкциях по выпуску', () => {
    test.each(guides)('порядок сборки и восстановление выпуска: %s', file => {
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
        expect(guide).toContain('`origin/main`');
        expect(guide).toContain('`pnpm version:sync --sync-only`');
        for (const action of ['project', 'pack']) expect(guide).toContain(`(../scripts/release-${action}/action.yml)`);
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

    test.each(lifecycle)('названия заданий, версии веток и макеты: %s', file => {
        const guide = text(file);
        const workflows = readdirSync(new URL('../.github/workflows/', import.meta.url)).filter(name => /\.ya?ml$/.test(name));
        expect(workflows.length).toBeGreaterThan(0);
        for (const workflow of workflows) {
            const { jobs } = parse(text(`.github/workflows/${workflow}`));
            for (const job of Object.values<{ name: string }>(jobs)) expect(guide).toContain(`**${job.name}**`);
        }
        for (const name of ['pre-release', 'release']) {
            const asset = `assets/lifecycle/${name}.png`;
            expect(guide).toContain(`](${asset})`);
            expect(
                readFileSync(new URL(`../docs/${asset}`, import.meta.url))
                    .subarray(0, 8)
                    .toString('hex')
            ).toBe('89504e470d0a1a0a');
        }
        expect(guide).toContain('20%');
        expect(guide).toContain('`release:skip`');
        expect(guide).toContain('`pipeline/checks`');
        expect(guide).toContain('| `feature/DSH-0.4.0` | `1.1.3` | `1.1.3-dsh-0.4.0` | `dsh-0.4.0` |');
        expect(guide).toContain('| `bugfix/Router` | `1.1.3` | `1.1.3-router` | `router` |');
    });

    test.each([...guides, ...lifecycle, 'README.md', 'docs/README_EN.md'])('нет устаревших инструкций: %s', file => {
        expect(text(file)).not.toMatch(/release:(?:major|minor|patch)|PR #N: pull_request|pr-10\b|pr-(?:preview|cleanup)\.yml/);
    });
});
