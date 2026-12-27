import { readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, expect, it, onTestFinished, vi } from 'vitest';
import { testTempDir } from '../../../test-temp.ts';
import { AddirStorage } from '../../src/host/services/AddirStorage.ts';
import { WorkspaceLinks } from '../../src/host/services/WorkspaceLinks.ts';
import { createRc5Profile } from './rc5Profile.ts';
import { testRegistry } from './registry.ts';

// При общем процессе хранилище могло получить настоящий renameSync в предыдущем файле.
vi.hoisted(() => { vi.resetModules(); });
vi.mock(import('node:fs'), async original => {
    const fs = await original();
    return { ...fs, renameSync: vi.fn(fs.renameSync) };
});
afterAll(() => { vi.resetModules(); });

function profile() {
    const { project, other, home, links } = createRc5Profile(testTempDir());
    const { registry, directories } = testRegistry(project);
    directories.set('two', [other]);
    const stores = join(home, 'storages');
    const file = join(stores, 'addir.json');
    const storage = new AddirStorage(file);
    const restart = () => new WorkspaceLinks(new AddirStorage(file), () => registry);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => { vi.restoreAllMocks(); });
    return { project, other, links, registry, directories, storage, file, stores, restart, warn };
}

it('transfers legacy payloads once including an explicitly empty list', async () => {
    const { project, links, storage, file, restart } = profile();
    await restart().migrate();
    const before = readFileSync(file);
    expect(storage.load()).toStrictEqual({ version: 2, workspaces: {}, byId: { one: links.workspaces[project], two: [] }, pending: [] });
    await restart().migrate();
    expect(readFileSync(file)).toEqual(before);
    expect(restart().entries('one', false)).toStrictEqual(links.workspaces[project]);
    expect(restart().entries('two', true)).toEqual([]);
    expect(() => restart().entries(project, false)).toThrow();
});

it.each(['duplicate', 'none', 'unavailable'])('retains %s ownership until explicit confirmation, even after restart', async situation => {
    const { project, directories, registry, links, storage, restart, warn } = profile();
    if (situation === 'duplicate') directories.set('third', [project]);
    if (situation === 'none') directories.delete('one');
    if (situation === 'unavailable') vi.spyOn(registry, 'findByMainDirectory').mockRejectedValueOnce(new Error('unavailable'));
    await restart().migrate();
    expect(warn).toHaveBeenCalledOnce();
    expect(storage.load().workspaces[project]).toStrictEqual(links.workspaces[project]);
    directories.set('one', [project]);
    const pending = await restart().permissions('one', true);
    expect(pending.conflicts).toEqual([project]);
    expect(restart().entries('one', false)).toEqual([]);
    expect(restart().entries('one', true)).toEqual([links.workspaces[project]?.[0]]);
    const before = storage.load();
    await expect(restart().permissions('one', true, { revision: pending.revision, confirmRoot: 'not-owner' })).rejects.toThrow();
    await expect(restart().permissions('one', true, { revision: pending.revision, folders: [] })).rejects.toThrow();
    expect(storage.load()).toStrictEqual(before);
    await restart().permissions('one', true, { revision: pending.revision, confirmRoot: project });
    await restart().migrate();
    expect(storage.load()).toStrictEqual({ version: 2, workspaces: {}, byId: { one: links.workspaces[project], two: [] }, pending: [] });
    if (situation === 'duplicate') expect(restart().entries('third', true)).toEqual([]);
});

it('does not overwrite an existing ID or forget the original when matching paths conflict', async () => {
    const { project, storage, restart, links } = profile();
    const data = storage.load();
    data.byId.one = [];
    storage.save(data);
    const pending = await restart().permissions('one', true);
    await expect(restart().permissions('one', true, { revision: pending.revision, confirmRoot: project })).rejects.toThrow('conflict');
    expect(storage.load()).toMatchObject({ workspaces: { [project]: links.workspaces[project] }, byId: { one: [] }, pending: [project] });
});

it('rechecks all candidates and request lifetime after an asynchronous lookup', async () => {
    const { project, registry, directories, storage, restart } = profile();
    directories.set('third', [project]);
    const pending = await restart().permissions('one', true);
    const before = storage.load();
    const change = { revision: pending.revision, confirmRoot: project };
    const active = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    await expect(restart().permissions('one', true, change, active)).rejects.toThrow('expired');
    const find = registry.findByMainDirectory.bind(registry);
    vi.spyOn(registry, 'findByMainDirectory').mockImplementationOnce(async root => {
        const owners = await find(root);
        directories.delete('third');
        return owners;
    });
    await expect(restart().permissions('one', true, change)).rejects.toThrow('ownership changed');
    await restart().migrate();
    expect(storage.load()).toStrictEqual(before);
});

it.each(['{', '{"version":3,"workspaces":{}}', '{"version":2,"workspaces":{},"pending":[],"byId":{"one":[{}]}}'])('never resets malformed storage %s', async text => {
    const { restart, file } = profile();
    writeFileSync(file, text);
    await expect(restart().migrate()).rejects.toThrow('workspace storage');
    expect(() => restart().entries('one', true)).toThrow('workspace storage');
    expect(readFileSync(file, 'utf8')).toBe(text);
});

it('preserves every byte and cleans temporary files on interrupted replacement', async () => {
    const { file, stores, restart } = profile();
    const before = readFileSync(file);
    const paths = readdirSync(stores);
    vi.mocked(renameSync).mockImplementationOnce(() => { throw new Error('interrupted'); });
    await expect(restart().migrate()).rejects.toThrow('interrupted');
    expect(renameSync).toHaveBeenLastCalledWith(expect.stringMatching(/\.tmp$/), file);
    expect(readFileSync(file)).toEqual(before);
    expect(readdirSync(stores)).toEqual(paths);
    await restart().migrate();
});

it('rejects stale migrations and snapshots from concurrent hosts under the writer lock', async () => {
    const { file, storage, restart } = profile();
    const stale = storage.load();
    const first = restart().migrate();
    const second = restart().migrate();
    await first;
    await expect(second).rejects.toThrow('changed');
    const saved = readFileSync(file);
    expect(() => storage.save(stale)).toThrow('changed');
    writeFileSync(`${file}.lock`, 'busy');
    expect(() => storage.save(storage.load())).toThrow('EEXIST');
    expect(readFileSync(file)).toEqual(saved);
    expect(readFileSync(`${file}.lock`, 'utf8')).toBe('busy');
});

it('saves by path, never by position, and never rewrites native folders or unrelated metadata', async () => {
    const { project, directories, links, storage, restart, file } = profile();
    const [docs, drafts] = links.workspaces[project] ?? [];
    if (!docs || !drafts) throw new Error('Incomplete fixture');
    const initial = await restart().permissions('one', true);
    expect(initial.folders).toEqual([{ path: project, primary: true, readOnly: false }]);
    const paths = [project, docs.path, drafts.path];
    directories.set('one', [...paths]);
    const current = await restart().permissions('one', true);
    const folders = [{ path: drafts.path, readOnly: true }, { path: docs.path, readOnly: false }];
    const before = readFileSync(file);
    const change = { revision: current.revision, folders };
    await expect(restart().permissions('one', false, change)).rejects.toThrow('changed');
    await expect(restart().permissions('two', true, change)).rejects.toThrow('changed');
    for (const next of [[project, drafts.path], [project, drafts.path, docs.path], [docs.path, project, drafts.path]]) {
        directories.set('one', next);
        await expect(restart().permissions('one', true, change)).rejects.toThrow('changed');
        expect(readFileSync(file)).toEqual(before);
    }
    directories.set('one', [...paths]);
    const saved = await restart().permissions('one', true, change);
    expect(directories.get('one')).toStrictEqual(paths);
    expect(await restart().permissions('one', true)).toStrictEqual(saved);
    expect(storage.load().byId).toStrictEqual({ one: [{ ...docs, readOnly: false }, { ...drafts, readOnly: true }], two: [] });
    directories.set('one', [drafts.path]);
    expect((await restart().permissions('one', true)).folders).toEqual([{ path: drafts.path, primary: true, readOnly: true }]);
    expect(restart().entries('one', false)[0]).toMatchObject({ alias: docs.alias, path: docs.path });
});
