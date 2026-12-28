import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { renderNotes } from './release-notes.ts';
import { canPublish, previewPattern, previewTag, previewVersion, stableVersion } from './release-version.ts';

const text = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const guides = ['docs/Versioning.md', 'docs/Versioning_EN.md'];
const lifecycle = ['docs/Lifecycle.md', 'docs/Lifecycle_EN.md'];
const example = (guide: string) => guide.split('```markdown\n')[1]?.split('\n```')[0];
const sections = (guide: string) => guide.split(/^#{1,6}\s+/m);
const inlineCode = (guide: string) => [...guide.matchAll(/`[^`\n]+`/g)].map(match => match[0].slice(1, -1));

describe('Примеры в инструкциях по выпуску', () => {
    test.each(guides)('порядок сборки и восстановление выпуска: %s', file => {
        const guide = text(file);
        const preparation = sections(guide).find(section => section.includes('`pnpm version:sync --check`')) ?? '';
        const commands = inlineCode(preparation).filter(value => value.startsWith('pnpm ') && value !== 'pnpm version:sync --sync-only');
        expect(commands).toEqual([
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
        const install = sections(guide).find(section => section.includes('/releases/download/')) ?? '';
        const examples = inlineCode(install);
        const tags = new Set(examples.filter(value => /^(feature|bugfix)\//.test(value)).map(previewTag));
        expect(tags.size).toBe(1);
        const [tag] = tags;
        const versions = inlineCode(guide).filter(value => previewPattern.test(value));
        expect(versions.map(version => version.slice(version.indexOf('-') + 1))).toContain(tag);

        const releases = 'https://github.com/BlindGazer/DSH/releases';
        const urls = [...install.matchAll(/https:\/\/[^\s`'"()]+\/dsh-(?:agents-router|openai-hub)\.tgz/g)].map(match => match[0]);
        const stable =
            examples.find(value => stableVersion.test(value)) ??
            urls.map(url => url.split('/').at(-2) ?? '').find(value => stableVersion.test(value));
        if (!stable) throw new Error('Нет примера установки стабильной версии');
        expect(new Set(urls)).toEqual(
            new Set([
                `${releases}/latest/download/dsh-agents-router.tgz`,
                `${releases}/download/${stable}/dsh-agents-router.tgz`,
                `${releases}/download/${tag}/dsh-agents-router.tgz`,
                `${releases}/download/${tag}/dsh-openai-hub.tgz`
            ])
        );
        expect(guide).not.toMatch(/versions-support-v|\/download\/pr-|\d+\.\d+\.\d+-pr\./);
    });

    test.each(lifecycle)('примеры веток соответствуют правилам публикации и расчёта версий: %s', file => {
        const rows = text(file)
            .split('\n')
            .filter(line => line.trimStart().startsWith('|'))
            .map(line =>
                line
                    .trim()
                    .slice(1, -1)
                    .split('|')
                    .map(cell => cell.trim())
            );
        const skipped = rows.find(cells => cells[2]?.includes('`Skipped`'));
        const ref = skipped?.[0]?.match(/`([^`\s]+)`/)?.[1];
        if (!ref) throw new Error('Нет примера ветки без выпуска');
        expect(canPublish(ref, true, true, []), ref).toBe(false);

        const prefixes = new Set<string>();
        for (const cells of rows) {
            if (cells.length !== 4) continue;
            const [branch, source, title, tag] = cells.map(cell => cell.match(/^`([^`]+)`$/)?.[1]);
            if (!branch && !source && !title && !tag) continue;
            if (!branch || !source) throw new Error(`Неполный пример версии: ${cells.join(' | ')}`);
            expect(title, branch).toBe(previewVersion(source, [], branch));
            expect(tag, branch).toBe(previewTag(branch));
            prefixes.add(branch.slice(0, branch.indexOf('/')));
        }
        expect(prefixes).toEqual(new Set(['feature', 'bugfix']));
    });

    test.each(lifecycle)('названия заданий и макеты: %s', file => {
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
    });

    test.each([...guides, ...lifecycle, 'README.md', 'docs/README_EN.md'])('нет устаревших инструкций: %s', file => {
        expect(text(file)).not.toMatch(/release:(?:major|minor|patch)|PR #N: pull_request|pr-10\b|pr-(?:preview|cleanup)\.yml/);
    });
});
