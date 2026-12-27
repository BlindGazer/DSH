import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import type { Config } from '../../src/host/config.ts';
import type { StoredWorkspaceMap } from '../../src/host/services/AddirStorage.ts';

const createdAt = '2026-12-01T12:00:00.000Z';
const time = Date.parse(createdAt);

// Имя каталога JSONL зависит от абсолютного пути проекта, в том числе от символов в пути к репозиторию.
function sessionLog(cwd: string, id: string, title: string) {
    const slug = cwd
        .replace(/[\\/:]+/g, '-')
        .replace(/[^A-Za-z0-9._-]/g, char => `~${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
        .replace(/^-+/, '');
    const header = { type: 'session', version: 4, id, createdAt: time, cwd, isSeeded: false, delegationDepth: 0 };
    const event = { type: 'session/title', seq: 0, time, data: { title, messageSeqs: [], source: { kind: 'user' } } };
    return {
        path: join('sessions', `--${slug.slice(0, 251)}--`, id, 'session.v4.jsonl'),
        text: `${JSON.stringify(header)}\n${JSON.stringify(event)}\n`
    };
}

// Вызывающий владеет каталогом запуска и удаляет его после испытаний, в том числе при сбое.
export function createRc5Profile(run: string) {
    const parent = realpathSync(run);
    const tests = join(realpathSync(join(import.meta.dirname, '../../../..')), '.temp', 'tests');
    if (!parent.startsWith(`${tests}${sep}`)) throw new Error('Expected a run under .temp/tests');
    const root = mkdtempSync(join(parent, 'rc5-'));
    const home = join(root, 'home');
    const directory = (name: string) => {
        const path = join(root, name);
        mkdirSync(path);
        return realpathSync.native(path);
    };
    const project = directory('project');
    const other = directory('other');
    const links: Pick<StoredWorkspaceMap, 'workspaces'> = {
        workspaces: {
            [project]: [
                { path: directory('docs'), alias: 'docs', description: 'Справка', readOnly: true, addedAt: time },
                { path: directory('drafts'), alias: 'drafts', description: 'Drafts', readOnly: false, addedAt: time + 1 }
            ],
            [other]: []
        }
    };
    const workspace = {
        unit: { name: 'workspace', version: 2 },
        global: {
            initialized: true,
            defaultWorkspaceId: 'ws-a',
            workspaceIds: ['ws-b', 'ws-a'],
            pinnedSessionIds: ['session-a'],
            archivedSessionIds: ['session-b']
        },
        tables: {
            workspaces: {
                'ws-a': { title: 'Project', path: project, sessionIds: ['session-a'], createdAt, updatedAt: createdAt },
                'ws-b': { title: 'Other', path: other, sessionIds: ['session-b'], createdAt, updatedAt: createdAt }
            }
        }
    };
    const schedule = {
        unit: { name: 'schedule', version: 2 },
        global: null,
        tables: {
            tasks: {
                'task-a': {
                    record: { id: 'task-a', kind: 'at', title: 'Review', prompt: 'Check drafts', scheduledAt: '2030-01-01T12:00:00.000Z' },
                    target: { kind: 'new', create: { cwd: project } },
                    involvedSessionIds: ['session-a'],
                    status: 'paused',
                    createdAt,
                    updatedAt: createdAt
                }
            }
        }
    };
    const settings: Config = { enforceReadOnly: true, vscodeEnabled: false };
    const patch = [
        '- id: session-persistence-jsonl',
        '  config:',
        "    root: !!js dshHomePath('sessions')",
        '    compression: none',
        '- id: dsh-workspace-manager',
        `  config: ${JSON.stringify(settings)}`
    ];
    const files = [
        { path: join('storages', 'workspace.json'), text: `${JSON.stringify(workspace)}\n` },
        { path: join('storages', 'schedule.json'), text: `${JSON.stringify(schedule)}\n` },
        { path: join('storages', 'addir.json'), text: `${JSON.stringify(links)}\n` },
        { path: join('profiles', 'web', 'cordis.patch.yml'), text: `${patch.join('\n')}\n` },
        sessionLog(project, 'session-a', 'Review'),
        sessionLog(other, 'session-b', 'History')
    ];
    for (const { path, text } of files) {
        mkdirSync(dirname(join(home, path)), { recursive: true });
        writeFileSync(join(home, path), text);
    }
    return { root, home, files, links, project, other };
}
