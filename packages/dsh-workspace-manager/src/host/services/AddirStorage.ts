/**
 * Persistent storage for workspace-to-directories mappings.
 * Saves directory associations durably under $DSH_HOME/storages/addir.json.
 *
 * @module dsh-workspace-manager/storage
 */

import { lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { canonicalizePath } from './pathUtils.ts';

export interface StoredDirectoryEntry {
    path: string;
    alias: string;
    description?: string;
    readOnly: boolean;
    addedAt: number;
}

export interface StoredWorkspaceMap {
    /**
     * Mapping: canonicalWorkspaceRoot -> array of associated directories
     */
    workspaces: Record<string, StoredDirectoryEntry[]>;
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
    // Регистр может различать разные проекты даже на одном диске. Проверяем только потенциальное совпадение.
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
        typeof entry.readOnly === 'boolean' &&
        Number.isFinite(entry.addedAt)
    );
}

export class AddirStorage {
    private memoryData: StoredWorkspaceMap | undefined;
    private storageSeen = false;

    constructor(private readonly storageFilePath: string = getDefaultStoragePath()) {
        if (storageFilePath === ':memory:') {
            this.memoryData = { workspaces: {} };
        }
    }

    load(workspace?: string): StoredWorkspaceMap {
        if (this.memoryData) {
            return JSON.parse(JSON.stringify(this.memoryData));
        }
        try {
            // Отсутствие файла допустимо лишь до первого подключения хранилища. Снятие защиты сохраняется явным пустым списком.
            if (!this.storageSeen && !lstatSync(this.storageFilePath, { throwIfNoEntry: false })) return { workspaces: {} };
            this.storageSeen = true;
            const data: StoredWorkspaceMap | null = JSON.parse(readFileSync(this.storageFilePath, 'utf8'));
            const map = data?.workspaces;
            if (
                data &&
                map &&
                typeof map === 'object' &&
                !Array.isArray(map) &&
                Object.entries(map).every(
                    ([root, entries]) => validRoot(root, workspace) && Array.isArray(entries) && entries.every(validEntry)
                )
            )
                return data;
        } catch {
            // Содержимое поврежденного файла и системные пути не должны попасть в ответ инструмента.
        }
        throw new Error('Cannot verify directory restrictions: workspace storage is unreadable or invalid.');
    }

    save(data: StoredWorkspaceMap): void {
        if (this.memoryData) {
            this.memoryData = JSON.parse(JSON.stringify(data));
            return;
        }
        mkdirSync(dirname(this.storageFilePath), { recursive: true });
        writeFileSync(this.storageFilePath, `${JSON.stringify(data, undefined, 2)}\n`, 'utf-8');
        this.storageSeen = true;
    }

    getDirectories(workspacePath: string): StoredDirectoryEntry[] {
        const canonical = canonicalizePath(workspacePath);
        const data = this.load(canonical);
        return data.workspaces[canonical] ?? [];
    }

    addDirectory(workspacePath: string, entry: StoredDirectoryEntry): void {
        const canonicalWorkspace = canonicalizePath(workspacePath);
        const canonicalEntryPath = canonicalizePath(entry.path);
        const data = this.load(canonicalWorkspace);

        const list = data.workspaces[canonicalWorkspace] ?? [];
        const filtered = list.filter(item => canonicalizePath(item.path) !== canonicalEntryPath && item.alias !== entry.alias);

        filtered.push({
            ...entry,
            path: canonicalEntryPath
        });

        data.workspaces[canonicalWorkspace] = filtered;
        this.save(data);
    }

    removeDirectory(workspacePath: string, pathOrAlias: string): boolean {
        const canonicalWorkspace = canonicalizePath(workspacePath);
        const data = this.load(canonicalWorkspace);
        const list = data.workspaces[canonicalWorkspace];
        if (!list) return false;

        const initialLen = list.length;
        const canonicalTarget = canonicalizePath(pathOrAlias);
        const filtered = list.filter(item => item.alias !== pathOrAlias && canonicalizePath(item.path) !== canonicalTarget);

        if (filtered.length !== initialLen) {
            data.workspaces[canonicalWorkspace] = filtered;
            this.save(data);
            return true;
        }

        return false;
    }
}
