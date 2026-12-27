import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { testTempDir } from '../../../test-temp.ts';
import { AddirStorage } from '../../src/host/services/AddirStorage.ts';
import { createRc5Profile } from './rc5Profile.ts';

describe('DSH 0.3.0-rc.5', () => {
    test('rejects a profile root outside the isolated test run area', () => {
        expect(() => createRc5Profile(import.meta.dirname)).toThrow('Expected a run under .temp/tests');
    });

    test('restores both domains, session history, plugin settings and per-directory permissions before upgrading', () => {
        const { root, home, files, links, project, other } = createRc5Profile(testTempDir());
        const backup = join(root, 'backup');
        const restored = join(root, 'restored');

        cpSync(home, backup, { recursive: true });
        // Если снимок зависит от исходных файлов, после потери оригиналов проверка должна упасть.
        for (const { path } of files) writeFileSync(join(home, path), '');
        cpSync(backup, restored, { recursive: true });

        const paths = readdirSync(restored, { recursive: true, withFileTypes: true })
            .filter(entry => entry.isFile())
            .map(entry => join(entry.parentPath, entry.name));
        expect(paths.toSorted()).toStrictEqual(files.map(file => join(restored, file.path)).toSorted());
        for (const { path, text } of files) expect(readFileSync(join(restored, path)), path).toStrictEqual(Buffer.from(text));

        const stores = join(restored, 'storages');
        expect(JSON.parse(readFileSync(join(stores, 'workspace.json'), 'utf8'))).toMatchObject({
            unit: { name: 'workspace', version: 2 },
            global: { workspaceIds: ['ws-b', 'ws-a'], pinnedSessionIds: ['session-a'], archivedSessionIds: ['session-b'] },
            tables: {
                workspaces: {
                    'ws-a': { path: project, sessionIds: ['session-a'] },
                    'ws-b': { path: other, sessionIds: ['session-b'] }
                }
            }
        });
        expect(JSON.parse(readFileSync(join(stores, 'schedule.json'), 'utf8'))).toMatchObject({
            unit: { name: 'schedule', version: 2 },
            tables: {
                tasks: {
                    'task-a': {
                        record: { id: 'task-a' },
                        target: { kind: 'new', create: { cwd: project } },
                        involvedSessionIds: ['session-a'],
                        status: 'paused'
                    }
                }
            }
        });

        const { workspaces } = new AddirStorage(join(stores, 'addir.json')).load();
        expect(workspaces).toStrictEqual(links.workspaces);
        expect(workspaces[project]?.map(({ alias, readOnly }) => [alias, readOnly])).toStrictEqual([
            ['docs', true],
            ['drafts', false]
        ]);
        expect(workspaces[other]).toStrictEqual([]);
    });
});
