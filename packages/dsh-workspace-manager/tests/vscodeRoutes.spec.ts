import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import type { VscodeDiscovery } from '../src/shared/models/Vscode.ts';

interface TestRoute {
    path: string;
    fetch(request: Request): Promise<Response>;
}

async function setup() {
    const root = realpathSync.native(mkdtempSync(join(testTempDir(), 'vscode-routes-')));
    const ctx = new Context();
    onTestFinished(async () => {
        await ctx.fiber.dispose();
        rmSync(root, { recursive: true, force: true });
    });
    const repo = join(root, 'repo');
    const other = join(root, 'other');
    const profile = join(root, 'profiles', 'desktop');
    mkdirSync(repo);
    mkdirSync(join(repo, '.git'));
    mkdirSync(other);
    mkdirSync(profile, { recursive: true });
    vi.stubEnv('DSH_HOME', root);
    vi.stubEnv('PATH', repo);
    // Подменяем только границу процесса: поиск и проверки перед spawn проходят по настоящим файлам.
    const spawn = vi.fn((_executable: string, _args: readonly string[]) => {
        const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
        queueMicrotask(() => child.emit('spawn'));
        return child;
    });
    vi.resetModules();
    vi.doMock('node:child_process', () => ({ spawn }));
    const { registerVscodeRoutes } = await import('../src/host/api/vscodeRoutes.ts');
    const routes = new Map<string, TestRoute>();
    const state = { path: repo, environment: 'one-env', enabled: true };
    const mainDirectory = vi.fn((id: string) => {
        if (id !== state.environment && id !== 'two-env') throw new Error('Missing environment');
        return state.path;
    });
    ctx.provide('connection', { fetch: { register: (route: TestRoute) => {
        routes.set(route.path, route);
        return () => routes.delete(route.path);
    } } });
    ctx.provide('workspaceRegistry', {
        get: (id: string) => id === 'one' || id === 'two' ? { id, defaultEnvironmentId: id === 'one' ? state.environment : 'two-env' } : undefined,
        environments: { mainDirectory }
    });
    await registerVscodeRoutes(ctx, () => state.enabled).await();
    const send = (action: string, body: Record<string, string> = {}) => {
        const route = routes.get(`/api/dsh-workspace-vscode/${action}`);
        if (!route) throw new Error('Missing VS Code route');
        return route.fetch(new Request(`http://localhost${route.path}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId: 'one', ...body })
        }));
    };
    const discover = async (): Promise<VscodeDiscovery> => {
        const response = await send('discover', { workspacePath: other });
        expect(response.status).toBe(200);
        return response.json();
    };
    return { state, mainDirectory, spawn, repo, other, profile, send, discover };
}

afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock('node:child_process');
    vi.resetModules();
});

it.each([false, true])('launches only the confirmed folder or workspace file (file: %s)', async useFile => {
    const { repo, other, discover, send, spawn, mainDirectory } = await setup();
    const file = join(repo, 'selected.code-workspace');
    if (useFile) writeFileSync(file, '{}');
    const { targetToken, workspaceFiles } = await discover();
    expect(workspaceFiles).toEqual(useFile ? [file] : []);
    expect(mainDirectory).toHaveBeenCalledWith('one-env');
    expect((await send('launch', { workspaceId: 'two', targetToken })).status).toBe(409);
    expect((await send('launch', { targetToken, workspaceFile: join(other, 'file.workspace') })).status).toBe(409);
    expect(spawn).not.toHaveBeenCalled();
    expect((await send('launch', { targetToken, workspacePath: other, ...(useFile ? { workspaceFile: file } : {}) })).status).toBe(200);
    expect(spawn).toHaveBeenCalledExactlyOnceWith(expect.any(String), ['--new-window', useFile ? file : repo], expect.objectContaining({ stdio: 'ignore' }));
});

it('refuses unknown, unavailable, redirected or profile paths and rechecks the target before spawning', async () => {
    const { repo, other, profile, mainDirectory, state, send, discover, spawn } = await setup();
    expect((await send('discover', { workspaceId: 'missing', workspacePath: repo })).status).toBe(404);
    const { targetToken } = await discover();
    state.path = other;
    await discover();
    expect((await send('launch', { targetToken })).status).toBe(409);
    const link = join(other, 'link');
    symlinkSync(repo, link, 'junction');
    for (const path of [profile, link, join(other, 'missing')]) {
        state.path = path;
        expect((await send('discover')).status).toBe(404);
        expect((await send('launch', { targetToken })).status).toBe(404);
    }
    state.path = repo;
    state.environment = 'replacement';
    expect((await send('launch', { targetToken })).status).toBe(409);
    state.environment = 'one-env';
    mainDirectory.mockReturnValueOnce(repo).mockReturnValueOnce(repo).mockReturnValueOnce(other);
    expect((await send('launch', { targetToken })).status).toBe(409);
    state.enabled = false;
    expect((await send('launch', { targetToken })).status).toBe(403);
    expect(spawn).not.toHaveBeenCalled();
});

it('rejects stale files, changed ignore rules and a parent replaced by an external link', async () => {
    const { repo, other, send, discover, spawn } = await setup();
    const nested = join(repo, 'nested');
    mkdirSync(nested);
    const file = join(nested, 'test.workspace');
    const empty = await discover();
    writeFileSync(file, '{}');
    expect((await send('launch', { targetToken: empty.targetToken })).status).toBe(409);
    const old = await discover();
    writeFileSync(file, '{"folders":[]}');
    const current = await discover();
    expect((await send('launch', { targetToken: old.targetToken, workspaceFile: file })).status).toBe(409);
    writeFileSync(join(repo, '.gitignore'), '*.workspace\n');
    const selection = { targetToken: current.targetToken, workspaceFile: file };
    expect((await send('launch', selection)).status).toBe(409);
    writeFileSync(join(repo, '.gitignore'), '');
    renameSync(nested, join(other, 'moved'));
    expect((await send('launch', selection)).status).toBe(409);
    symlinkSync(join(other, 'moved'), nested, 'junction');
    expect((await send('launch', selection)).status).toBe(409);
    expect(spawn).not.toHaveBeenCalled();
});
