import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { expect, it, onTestFinished, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { registerWorktreeRoutes } from '../src/host/api/worktreeRoutes.ts';
import type { WorkspaceDirectoriesService } from '../src/shared/models/WorkspaceDirectories.ts';
import type { WorktreeInspection } from '../src/shared/models/Worktree.ts';

interface TestRoute {
    path: string;
    methods: readonly string[];
    fetch(request: Request): Promise<Response>;
}

async function setup() {
    const root = realpathSync.native(mkdtempSync(join(testTempDir(), 'worktree-routes-')));
    const ctx = new Context();
    onTestFinished(async () => {
        await ctx.fiber.dispose();
        rmSync(root, { recursive: true, force: true });
    });
    const repo = join(root, 'repo');
    const other = join(root, 'other');
    mkdirSync(repo);
    mkdirSync(other);
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args], {
        encoding: 'utf8',
        env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/i.test(key))), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
    }).trim();
    git('init', '-q', '-b', 'main');
    git('commit', '--allow-empty', '-qm', 'fixture');
    const service = {
        list: vi.fn<WorkspaceDirectoriesService['list']>().mockReturnValue([]),
        getDirectoriesForWorkspace: vi.fn<WorkspaceDirectoriesService['getDirectoriesForWorkspace']>().mockReturnValue([])
    };
    const routes = new Map<string, TestRoute>();
    const state = { path: repo, environment: 'environment-one' };
    const mainDirectory = vi.fn((environment: string) => {
        if (environment !== state.environment && environment !== 'environment-two') throw new Error('Missing environment');
        return state.path;
    });
    ctx.provide('connection', {
        fetch: { register: (route: TestRoute) => {
            routes.set(route.path, route);
            return () => routes.delete(route.path);
        } }
    });
    ctx.provide('workspaceRegistry', {
        get: (id: string) => id === 'one' || id === 'two' ? { id, defaultEnvironmentId: id === 'one' ? state.environment : 'environment-two' } : undefined,
        environments: { mainDirectory },
        findByMainDirectory: async () => []
    });
    await registerWorktreeRoutes(ctx, service).await();
    const send = (action: string, body: Record<string, string | boolean | { readonly mode: string }>, contentType = 'application/json') => {
        const route = routes.get(`/api/dsh-workspace-worktree/${action}`);
        if (!route) throw new Error('Expected Connection Fetch route');
        expect(route.methods).toEqual(['POST']);
        return route.fetch(new Request(`http://localhost${route.path}`, {
            method: 'POST', headers: { 'Content-Type': contentType }, body: JSON.stringify({ workspaceId: 'one', ...body })
        }));
    };
    const inspect = async () => {
        const response = await send('inspect', { workspacePath: other });
        expect(response.status).toBe(200);
        const { repository }: { repository: WorktreeInspection } = await response.json();
        expect(repository.defaultBasePath).toBe(join(repo, '.worktrees'));
        expect(repository.targetToken).toBeTruthy();
        return repository.targetToken;
    };
    const selection = { mode: 'new', branch: 'topic', sourceBranch: 'main', basePath: join(repo, '.worktrees'), folderName: 'topic' };
    return { repo, other, state, selection, mainDirectory, inspect, send, git, service };
}

it('creates and opens a checkout only from a matching inspection of the registered environment', async () => {
    const { repo, other, selection, mainDirectory, inspect, send } = await setup();
    expect((await send('prepare', { selection }, 'text/plain')).status).toBe(415);
    expect((await send('prepare', { workspaceId: 'unknown', workspacePath: repo, selection })).status).toBe(404);
    expect((await send('prepare', { selection: { mode: 'new' } })).status).toBe(400);
    expect((await send('prepare', { selection })).status).toBe(409);
    const targetToken = await inspect();
    expect(mainDirectory).toHaveBeenCalledWith('environment-one');
    expect((await send('prepare', { workspaceId: 'two', targetToken, selection })).status).toBe(409);
    expect(existsSync(selection.basePath)).toBe(false);
    const path = join(selection.basePath, selection.folderName);
    expect(await (await send('prepare', { workspacePath: other, selection, targetToken })).json()).toEqual({ ok: true, path });
    const open = { mode: 'open', path };
    expect((await send('prepare', { selection: open, targetToken })).status).toBe(409);
    expect(await (await send('prepare', { selection: open, targetToken: await inspect() })).json()).toEqual({ ok: true, path });
});

it('refuses stale create and delete requests even after a second inspection', async () => {
    const { repo, other, state, selection, inspect, send, git } = await setup();
    const path = join(other, 'linked');
    git('worktree', 'add', '-q', '-b', 'linked', path);
    const targetToken = await inspect();
    state.path = other;
    const deletion = { worktreePath: path, expectedBranch: 'linked', targetToken };
    expect((await send('prepare', { selection, targetToken })).status).toBe(409);
    expect((await send('delete', deletion)).status).toBe(409);
    state.path = repo;
    state.environment = 'new-id';
    await inspect();
    expect((await send('prepare', { selection, targetToken })).status).toBe(409);
    expect((await send('delete', deletion)).status).toBe(409);
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
    expect(existsSync(selection.basePath)).toBe(false);
    expect(git('branch', '--list', 'topic')).toBe('');
});

it('rejects unavailable roots, replaced directories and a redirected default destination before touching Git', async () => {
    const { repo, other, state, selection, inspect, send, git } = await setup();
    const targetToken = await inspect();
    state.path = join(other, 'missing');
    expect((await send('prepare', { selection, targetToken })).status).toBe(404);
    state.path = repo;
    const saved = join(other, 'saved');
    renameSync(repo, saved);
    mkdirSync(repo);
    expect((await send('prepare', { selection, targetToken })).status).toBe(409);
    rmSync(repo, { recursive: true });
    renameSync(saved, repo);
    symlinkSync(other, selection.basePath, 'junction');
    expect(await (await send('prepare', { selection, targetToken })).json()).toEqual({ ok: false, code: 'invalidBasePath' });
    expect(existsSync(join(other, 'topic'))).toBe(false);
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
    expect(git('branch', '--list', 'topic')).toBe('');
});

it('rechecks protection by workspace id and the live environment after asynchronous Git checks', async () => {
    const { repo, other, service, selection, inspect, send, mainDirectory } = await setup();
    const targetToken = await inspect();
    const directories = service.getDirectoriesForWorkspace.mockReturnValue([
        { path: selection.basePath, alias: 'protected', readOnly: true, addedAt: 0, source: 'dynamic' }
    ]);
    expect(await (await send('prepare', { selection, targetToken })).json()).toEqual({ ok: false, code: 'readOnly' });
    expect(directories).toHaveBeenCalledWith('one');
    directories.mockImplementationOnce(() => { throw new Error('Unavailable protection'); });
    expect(await (await send('prepare', { selection, targetToken })).json()).toEqual({ ok: false, code: 'readOnly' });
    directories.mockReturnValue([]);
    mainDirectory.mockReturnValueOnce(repo).mockReturnValueOnce(repo).mockReturnValue(other);
    expect(await (await send('prepare', { selection, targetToken })).json()).toEqual({ ok: false, code: 'worktreeChanged' });
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
    expect(existsSync(selection.basePath)).toBe(false);
});
