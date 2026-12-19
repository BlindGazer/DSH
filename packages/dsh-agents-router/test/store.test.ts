import { randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, expect, test } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { RouterStore } from '../src/host/services/store.ts';

const sessionId = 'session_test_123';
const projectRoot = fileURLToPath(new URL('../examples/demo-project', import.meta.url));

test('ignores legacy locale without resetting or persisting it in global settings', async () => {
    const home = await mkdtemp(path.join(await realpath(testTempDir()), 'dsh-router-test-legacy-'));
    try {
        const store = new RouterStore(home);
        const settings = { theme: 'dark', pollingIntervalMs: 5000, globalLogging: true };
        const file = store.globalSettingsFile();
        await mkdir(store.base);
        await writeFile(file, JSON.stringify({ version: 1, settings: { ...settings, locale: 'invalid-legacy-value' } }));

        const loaded = await store.loadGlobalSettings();
        expect(loaded).toStrictEqual({ settings, warning: undefined });
        expect(await store.saveGlobalSettings(loaded.settings)).toStrictEqual({ saved: true, settings, errors: [] });
        expect(JSON.parse(await readFile(file, 'utf8'))).toStrictEqual({ version: 1, settings });
        expect(await store.loadGlobalSettings()).toStrictEqual(loaded);
    } finally {
        await rm(home, { recursive: true });
    }
});

test('stores global settings and isolates bounded audit logs under DSH home', async () => {
    const home = path.join(testTempDir(), `dsh-router-test-${randomUUID()}`);
    await mkdir(home);
    try {
        const store = new RouterStore(home);
        assert.deepEqual((await store.loadGlobalSettings()).settings, {
            theme: 'auto',
            pollingIntervalMs: 3000,
            globalLogging: false
        });
        const projectDefaults = (await store.loadProjectSettings(projectRoot)).settings;
        assert.equal(projectDefaults.redirectRootInstructionFiles, false);
        assert.deepEqual(projectDefaults.rootInstructionFileNames, ['AGENTS.md']);
        assert.equal(projectDefaults.redirectInstructionDirectories, false);
        assert.deepEqual(projectDefaults.instructionDirectoryNames, ['.cursor', '.claude']);
        assert.equal((await store.saveGlobalSettings({ globalLogging: true })).saved, true);
        assert.equal((await store.saveProjectSettings(projectRoot, { projectLogging: true })).saved, true);
        assert.equal(await store.appendAuditLog(projectRoot, sessionId, 'event: test'), true);
        assert.match(await store.readAuditLog(projectRoot, sessionId), /event: test/);
        assert.equal(await store.saveProjectSettings(projectRoot, { projectLogging: false }).then(result => result.saved), true);
        assert.equal(await store.readAuditLog(projectRoot, sessionId), '');

        await store.saveProjectSettings(projectRoot, { projectLogging: true });
        for (let index = 0; index < 205; index++) await store.appendAuditLog(projectRoot, sessionId, `event: ${index}`);
        const bounded = await store.readAuditLog(projectRoot, sessionId);
        assert.equal((bounded.match(/^## #/gm) ?? []).length, 200);
        await store.appendAuditLog(projectRoot, sessionId, `event: ${'x'.repeat(300 * 1024)}`);
        assert.ok(Buffer.byteLength(await store.readAuditLog(projectRoot, sessionId), 'utf8') <= 256 * 1024);
        await store.saveGlobalSettings({ globalLogging: false });
        assert.equal(await store.readAuditLog(projectRoot, sessionId), '');
        assert.equal((await store.saveGlobalSettings({ pollingIntervalMs: 2500 })).saved, false);

        const target = await realpath(home);
        assert.equal(path.dirname(target), await realpath(testTempDir()));
        assert.ok(path.basename(target).startsWith('dsh-router-test-'));
    } finally {
        const target = await realpath(home);
        assert.equal(path.dirname(target), await realpath(testTempDir()));
        assert.ok(path.basename(target).startsWith('dsh-router-test-'));
        await rm(target, { recursive: true });
    }
});

test('rejects audit files that have hard links outside the DSH home', async () => {
    const root = path.join(testTempDir(), `dsh-router-test-hardlink-${randomUUID()}`);
    const home = path.join(root, 'home');
    const linkedFile = path.join(root, 'linked.log');
    await mkdir(home, { recursive: true });
    try {
        const store = new RouterStore(home);
        await store.saveGlobalSettings({ globalLogging: true });
        await store.saveProjectSettings(projectRoot, { projectLogging: true });
        await store.appendAuditLog(projectRoot, sessionId, 'event: safe');
        await link(store.auditFile(projectRoot, sessionId), linkedFile);
        await expect(store.readAuditLog(projectRoot, sessionId)).rejects.toThrow(/private regular file/);
        await expect(store.appendAuditLog(projectRoot, sessionId, 'event: blocked')).rejects.toThrow(/private regular file/);
    } finally {
        const target = await realpath(root);
        assert.equal(path.dirname(target), await realpath(testTempDir()));
        assert.ok(path.basename(target).startsWith('dsh-router-test-hardlink-'));
        await rm(target, { recursive: true });
    }
});

test('loads legacy project settings as relative without resetting other fields', async () => {
    const root = await mkdtemp(path.join(testTempDir(), 'dsh-router-legacy-project-'));
    try {
        const store = new RouterStore(path.join(root, 'home'));
        const workspace = path.join(root, 'workspace');
        await store.writeJson(store.projectFile(workspace), {
            version: 1,
            projectRoot: workspace,
            settings: { discoveryMode: 'fallback', instructionsRoot: 'custom', tokenBudget: 9000 }
        });
        expect(await store.loadProjectSettings(workspace)).toMatchObject({
            warning: undefined,
            settings: { resolverMode: 'relative', discoveryMode: 'fallback', instructionsRoot: 'custom', tokenBudget: 9000 }
        });
    } finally {
        await rm(root, { recursive: true });
    }
});

test('persists an absent absolute source without local agents and protects saved settings on invalid input', async () => {
    const root = await mkdtemp(path.join(testTempDir(), 'dsh-router-absolute-project-'));
    try {
        const home = path.join(root, 'home');
        const store = new RouterStore(home);
        const workspace = path.join(root, 'workspace');
        const instructionsRoot = path.join(root, 'missing-instructions');
        await mkdir(workspace);
        const input = { resolverMode: 'absolute', discoveryMode: 'strict', instructionsRoot };
        expect(await store.saveProjectSettings(workspace, input)).toMatchObject({ saved: true, settings: input });
        const second = path.join(root, 'second');
        await mkdir(second);
        expect((await store.saveProjectSettings(second, input)).saved).toBe(true);
        for (const [relative, expected] of [
            ['./', '.'],
            ['./agents', 'agents']
        ] as const) {
            const settings = { instructionsRoot: relative, redirectRootInstructionFiles: true };
            expect((await store.saveProjectSettings(second, settings)).saved).toBe(true);
            expect(await new RouterStore(home).loadProjectSettings(second)).toMatchObject({
                warning: undefined,
                settings: { ...settings, instructionsRoot: expected, resolverMode: 'relative' }
            });
        }
        const reopened = new RouterStore(home);
        expect(await reopened.loadProjectSettings(workspace)).toMatchObject({ warning: undefined, settings: input });
        const file = reopened.projectFile(workspace);
        const saved = await readFile(file, 'utf8');
        for (const invalid of [
            { instructionsRoot: './D:/external' },
            { instructionsRoot: 'agents\0invalid' },
            { ...input, mainFile: 'a\0b' },
            { ...input, rulesFolder: ' .. ' },
            { ...input, skillsFolder: 'x\0y' },
            { ...input, rootInstructionFileNames: [' .. '] },
            { ...input, instructionDirectoryNames: [' . '] },
            { ...input, discoveryMode: 'fallback' },
            { ...input, instructionsRoot: 'agents' },
            { ...input, resolverMode: 'relative' },
            { ...input, resolverMode: 'invalid' }
        ]) {
            expect(await reopened.saveProjectSettings(workspace, invalid)).toMatchObject({ saved: false, settings: input });
        }
        expect(await readFile(file, 'utf8')).toBe(saved);
    } finally {
        await rm(root, { recursive: true });
    }
});

test('stores project settings and per-session worksets outside the project root', async () => {
    const home = path.join(testTempDir(), `dsh-router-test-${randomUUID()}`);
    await mkdir(home);
    try {
        const store = new RouterStore(home);
        const changed = await store.saveProjectSettings(projectRoot, {
            tokenBudget: 9000,
            redirectRootInstructionFiles: true,
            rootInstructionFileNames: ['AGENTS.md', 'CLAUDE.md'],
            redirectInstructionDirectories: true,
            instructionDirectoryNames: ['.cursor', 'docs']
        });
        assert.equal(changed.saved, true);
        const reloaded = (await store.loadProjectSettings(projectRoot)).settings;
        assert.equal(reloaded.tokenBudget, 9000);
        assert.equal(reloaded.redirectRootInstructionFiles, true);
        assert.deepEqual(reloaded.rootInstructionFileNames, ['AGENTS.md', 'CLAUDE.md']);
        assert.equal(reloaded.redirectInstructionDirectories, true);
        assert.deepEqual(reloaded.instructionDirectoryNames, ['.cursor', 'docs']);
        const updated = await store.updateSession(sessionId, projectRoot, state => ({
            ...state,
            activePaths: ['src/a.ts', 'src/a.ts']
        }));
        assert.deepEqual(updated.state.activePaths, ['src/a.ts']);
        const restored = await new RouterStore(home).loadSession(sessionId, projectRoot);
        assert.deepEqual(restored.state.activePaths, ['src/a.ts']);
        assert.equal((await store.resetSession(sessionId, projectRoot)).state.activePaths.length, 0);
        const invalid = await store.saveProjectSettings(projectRoot, { instructionsRoot: '../escape' });
        assert.equal(invalid.saved, false);
        assert.equal(invalid.settings.tokenBudget, 9000);
        const invalidName = await store.saveProjectSettings(projectRoot, { rootInstructionFileNames: ['../outside.md'] });
        assert.equal(invalidName.saved, false);
        assert.match(invalidName.errors.join('; '), /single path segments/);
    } finally {
        const target = await realpath(home);
        assert.equal(path.dirname(target), await realpath(testTempDir()));
        assert.ok(path.basename(target).startsWith('dsh-router-test-'));
        await rm(target, { recursive: true });
    }
});
