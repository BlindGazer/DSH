import { randomUUID } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { canonicalizePath } from './pathUtils.ts';

export interface StoredDirectoryEntry {
    path: string;
    alias: string;
    description?: string;
    readOnly: boolean;
    addedAt: number;
    native?: boolean;
}

interface LegacyMap {
    workspaces: Record<string, StoredDirectoryEntry[]>;
}

export interface StoredWorkspaceMap extends LegacyMap {
    version: 2;
    byId: Record<string, StoredDirectoryEntry[]>;
    pending: string[];
}

export function getDefaultStoragePath(): string {
    const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');
    return join(dshHome, 'storages', 'addir.json');
}

function validPath(path: string): boolean {
    return typeof path === 'string' && isAbsolute(path) && !path.includes('\0');
}

function validRoot(root: string, workspace?: string): boolean {
    if (!validPath(root) || resolve(root) !== root) return false;
    if (!workspace || root === workspace || root.toLowerCase() !== workspace.toLowerCase()) return true;
    const stored = statSync(root, { bigint: true, throwIfNoEntry: false });
    const current = statSync(workspace, { bigint: true, throwIfNoEntry: false });
    return !stored || !current || stored.dev !== current.dev || stored.ino !== current.ino;
}

function validEntry(entry: StoredDirectoryEntry): boolean {
    return (
        entry !== null &&
        typeof entry === 'object' &&
        validPath(entry.path) &&
        typeof entry.alias === 'string' &&
        (entry.description === undefined || typeof entry.description === 'string') &&
        (entry.native === undefined || typeof entry.native === 'boolean') &&
        typeof entry.readOnly === 'boolean' &&
        Number.isFinite(entry.addedAt)
    );
}

function validMap(map: LegacyMap['workspaces'], key: (value: string) => boolean): boolean {
    return (
        !!map &&
        typeof map === 'object' &&
        !Array.isArray(map) &&
        Object.entries(map).every(([id, entries]) => key(id) && Array.isArray(entries) && entries.every(validEntry))
    );
}

export function validId(id: string): boolean {
    return typeof id === 'string' && !!id.trim() && !/[\\/\0]/.test(id) && !Object.hasOwn(Object.prototype, id);
}

const invalid = 'Cannot verify directory restrictions: workspace storage is unreadable or invalid.';

function decode(text: string, workspace?: string): StoredWorkspaceMap {
    const data: StoredWorkspaceMap = JSON.parse(text);
    if (!data || !validMap(data.workspaces, root => validRoot(root, workspace))) throw new Error(invalid);
    if (!Object.hasOwn(data, 'version') && !Object.hasOwn(data, 'byId') && !Object.hasOwn(data, 'pending')) {
        return { ...data, version: 2, byId: {}, pending: [] };
    }
    if (
        data.version !== 2 ||
        !validMap(data.byId, validId) ||
        !Array.isArray(data.pending) ||
        !data.pending.every(root => typeof root === 'string' && Object.hasOwn(data.workspaces, root))
    )
        throw new Error(invalid);
    return data;
}

export class AddirStorage {
    private memoryText: string | undefined;
    private storageSeen = false;
    private readonly originals = new WeakMap<LegacyMap, string | undefined>();

    constructor(private readonly storageFilePath: string = getDefaultStoragePath()) {}

    private read(): string | undefined {
        if (this.storageFilePath === ':memory:') return this.memoryText;
        const stat = lstatSync(this.storageFilePath, { throwIfNoEntry: false });
        if (!stat && !this.storageSeen) return;
        this.storageSeen = true;
        if (!stat?.isFile()) throw new Error(invalid);
        return readFileSync(this.storageFilePath, 'utf8');
    }

    load(workspace?: string): StoredWorkspaceMap {
        try {
            const text = this.read();
            const data = decode(text ?? '{"workspaces":{}}', workspace);
            this.originals.set(data, text);
            return data;
        } catch {
            throw new Error(invalid);
        }
    }

    save(data: StoredWorkspaceMap | LegacyMap): void {
        const text = `${JSON.stringify(data, undefined, 2)}\n`;
        decode(text);
        const file = this.storageFilePath;
        // Новый объект без снимка может лишь создать отсутствующий файл, но не заменить существующий.
        const expected = this.originals.get(data);
        const check = () => {
            if (this.read() !== expected) throw new Error('Workspace storage changed; reload before saving.');
        };
        if (file === ':memory:') {
            check();
            this.memoryText = text;
        } else {
            mkdirSync(dirname(file), { recursive: true });
            const lock = `${file}.lock`;
            const temp = `${file}.${randomUUID()}.tmp`;
            // Сериализуем запись между процессами и проверяем исходный снимок уже под блокировкой.
            const fd = openSync(lock, 'wx', 0o600);
            try {
                check();
                writeFileSync(temp, text, { flag: 'wx', mode: 0o600, flush: true });
                check();
                renameSync(temp, file);
                this.storageSeen = true;
            } finally {
                closeSync(fd);
                rmSync(lock, { force: true });
                rmSync(temp, { force: true });
            }
        }
        this.originals.set(data, text);
    }

    getDirectories(key: string): StoredDirectoryEntry[] {
        const data = this.load();
        if (!validId(key)) throw new Error('Invalid workspace id');
        return data.byId[key] ?? [];
    }

    addDirectory(id: string, entry: StoredDirectoryEntry): void {
        if (!validId(id)) throw new Error('Invalid workspace id');
        const data = this.load();
        const path = canonicalizePath(entry.path);
        const list = data.byId[id] ?? [];
        data.byId[id] = [...list.filter(item => canonicalizePath(item.path) !== path && item.alias !== entry.alias), { ...entry, path }];
        this.save(data);
    }

    removeDirectory(id: string, pathOrAlias: string): boolean {
        if (!validId(id)) throw new Error('Invalid workspace id');
        const data = this.load();
        const list = data.byId[id];
        if (!list) return false;
        const target = canonicalizePath(pathOrAlias);
        const filtered = list.filter(item => item.native || (item.alias !== pathOrAlias && canonicalizePath(item.path) !== target));
        if (filtered.length === list.length) return false;
        data.byId[id] = filtered;
        this.save(data);
        return true;
    }
}
