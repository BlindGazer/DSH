/**
 * Implementation of the WorkspaceDirectoriesService.
 *
 * @module dsh-plugin-workspace-directories/service
 */

import { existsSync, statSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import type { AddDirectoryOptions, LinkedDirectory, WorkspaceDirectoriesService } from '../../shared/models/WorkspaceDirectories.ts';
import type { ResolvedConfig } from '../config.ts';
import { AddirStorage, type StoredDirectoryEntry } from './AddirStorage.ts';
import { canonicalizePath, isHarnessProfilePath, isSubPath } from './pathUtils.ts';

export { canonicalizePath, isHarnessProfilePath, isSubPath } from './pathUtils.ts';

export class WorkspaceDirectoriesServiceImpl implements WorkspaceDirectoriesService {
    /**
     * Global directory map: canonicalPath -> LinkedDirectory
     */
    private readonly globalEntries = new Map<string, LinkedDirectory>();

    /**
     * Session-scoped directory entries: sessionId -> (canonicalPath -> LinkedDirectory)
     */
    private readonly sessionEntries = new Map<string, Map<string, LinkedDirectory>>();
    private readonly unlinked = new Map<string, Map<string, number>>();

    /**
     * Session primary cwd: sessionId -> canonicalPath
     */
    private readonly sessionPrimaries = new Map<string, string>();

    /**
     * Global primary cwd fallback
     */
    private defaultPrimaryPath: string;

    /**
     * Persistent storage engine
     */
    readonly storage: AddirStorage;

    constructor(
        private readonly config: ResolvedConfig,
        defaultCwd: string = process.cwd(),
        storage?: AddirStorage
    ) {
        this.storage = storage ?? new AddirStorage();
        this.defaultPrimaryPath = canonicalizePath(defaultCwd);
        // A Desktop Host's working directory is its profile directory; registering that
        // would advertise application state as a workspace root in every prompt.
        if (!isHarnessProfilePath(this.defaultPrimaryPath)) {
            this.registerPrimary(this.defaultPrimaryPath);
        }
        this.loadConfigDefaults();
    }

    // Сохраненные подключения могут измениться в другом Host. Не смешиваем их с временными записями сессии.
    private currentEntries(sessionId?: string, includeUnlinked = false): Map<string, LinkedDirectory> {
        const entries = new Map(this.getSessionMap(sessionId));
        const primary = this.getPrimaryPath(sessionId);
        if (!entries.has(primary) && isHarnessProfilePath(primary)) return entries;
        for (const item of this.storage.getDirectories(primary)) {
            const path = canonicalizePath(item.path);
            const existing = entries.get(path);
            if (existing) {
                if (existing.source !== 'primary' && item.readOnly && !existing.readOnly)
                    entries.set(path, { ...existing, readOnly: true });
                continue;
            }
            if (!item.readOnly && !statSync(path, { throwIfNoEntry: false })?.isDirectory()) continue;
            entries.set(path, { ...item, path, alias: this.ensureUniqueAlias(item.alias, entries), source: 'dynamic' });
        }
        // Сначала распределяем псевдонимы, чтобы отключенное имя не перешло к соседнему каталогу.
        if (sessionId && !includeUnlinked) {
            for (const [path, addedAt] of this.unlinked.get(sessionId) ?? []) {
                if (entries.get(path)?.addedAt === addedAt) entries.delete(path);
            }
        }
        return entries;
    }

    private loadConfigDefaults(): void {
        for (const dir of this.config.defaultDirectories) {
            try {
                const canonical = canonicalizePath(dir.path);
                if (!existsSync(canonical) || !statSync(canonical).isDirectory()) {
                    continue;
                }
                const alias = dir.alias || basename(canonical);
                const entry: LinkedDirectory = {
                    path: canonical,
                    alias: this.ensureUniqueAlias(alias, this.globalEntries),
                    ...(dir.description ? { description: dir.description } : {}),
                    readOnly: dir.readOnly ?? false,
                    addedAt: Date.now(),
                    source: 'config'
                };
                this.globalEntries.set(canonical, entry);
            } catch {
                // Skip invalid static configurations gracefully
            }
        }
    }

    private registerPrimary(cwd: string): LinkedDirectory {
        const canonical = canonicalizePath(cwd);
        const entry: LinkedDirectory = {
            path: canonical,
            alias: 'primary',
            description: 'Primary workspace root (cwd)',
            readOnly: false,
            addedAt: Date.now(),
            source: 'primary'
        };
        this.globalEntries.set(canonical, entry);
        return entry;
    }

    private ensureUniqueAlias(desiredAlias: string, entries: Map<string, LinkedDirectory>): string {
        const existingAliases = new Set(Array.from(entries.values()).map(e => e.alias));
        if (!existingAliases.has(desiredAlias)) return desiredAlias;

        let counter = 1;
        while (existingAliases.has(`${desiredAlias}-${counter}`)) {
            counter++;
        }
        return `${desiredAlias}-${counter}`;
    }

    private getSessionMap(sessionId?: string): Map<string, LinkedDirectory> {
        if (!sessionId) return this.globalEntries;
        let map = this.sessionEntries.get(sessionId);
        if (!map) {
            map = new Map(this.globalEntries);
            this.sessionEntries.set(sessionId, map);
        }
        return map;
    }

    private getPrimaryPath(sessionId?: string): string {
        if (sessionId) {
            return this.sessionPrimaries.get(sessionId) ?? this.defaultPrimaryPath;
        }
        return this.defaultPrimaryPath;
    }

    setPrimary(cwd: string, sessionId?: string): LinkedDirectory {
        const canonical = canonicalizePath(cwd);
        const entry: LinkedDirectory = {
            path: canonical,
            alias: 'primary',
            description: 'Primary workspace root (cwd)',
            readOnly: false,
            addedAt: Date.now(),
            source: 'primary'
        };
        if (sessionId) {
            if (this.sessionPrimaries.get(sessionId) === canonical) return entry;
            if (this.getPrimaryPath(sessionId) !== canonical) this.unlinked.delete(sessionId);
            this.sessionPrimaries.set(sessionId, canonical);
            const map = this.getSessionMap(sessionId);
            // Рабочий каталог процесса не должен давать исключение из защиты вместо корня сессии.
            for (const [path, dir] of map) {
                if (dir.source === 'primary') map.delete(path);
            }
            map.set(canonical, entry);
        } else {
            this.defaultPrimaryPath = canonical;
            this.globalEntries.set(canonical, entry);
        }
        return entry;
    }

    getDirectoriesForWorkspace(workspacePath: string): readonly LinkedDirectory[] {
        const canonicalWorkspace = canonicalizePath(workspacePath);
        const stored = this.storage.getDirectories(canonicalWorkspace);
        return stored.map(s => ({
            path: s.path,
            alias: s.alias,
            description: s.description,
            readOnly: s.readOnly,
            addedAt: s.addedAt,
            source: 'dynamic' as const
        }));
    }

    replaceWorkspaceDirectories(workspacePath: string, directories: readonly AddDirectoryOptions[]): readonly LinkedDirectory[] {
        const workspace = canonicalizePath(workspacePath);
        const previous = this.storage.getDirectories(workspace);
        const paths = new Set<string>([workspace]);
        const aliases = new Set<string>(['primary']);
        const entries = directories.map((directory): StoredDirectoryEntry => {
            const path = canonicalizePath(isAbsolute(directory.path) ? directory.path : resolve(workspace, directory.path));
            if (!directory.path.trim() || !existsSync(path) || !statSync(path).isDirectory()) {
                throw new Error(`Directory does not exist: "${directory.path}"`);
            }
            if (paths.has(path)) throw new Error(`Duplicate or primary directory: "${path}"`);
            const explicitAlias = directory.alias?.trim();
            let alias = explicitAlias || basename(path);
            if (explicitAlias && aliases.has(alias)) throw new Error(`Duplicate directory alias: "${alias}"`);
            const baseAlias = alias;
            let suffix = 1;
            while (aliases.has(alias)) alias = `${baseAlias}-${suffix++}`;
            paths.add(path);
            aliases.add(alias);
            return {
                path,
                alias,
                readOnly: directory.readOnly ?? false,
                ...(directory.description?.trim() ? { description: directory.description.trim() } : {}),
                addedAt: previous.find(entry => entry.path === path)?.addedAt ?? Date.now()
            };
        });
        const data = this.storage.load(workspace);
        data.workspaces[workspace] = entries;
        this.storage.save(data);
        return this.getDirectoriesForWorkspace(workspace);
    }

    async addDirectoryToWorkspace(workspacePath: string, options: AddDirectoryOptions): Promise<LinkedDirectory> {
        const canonicalWorkspace = canonicalizePath(workspacePath);
        const rawPath = options.path.trim();
        if (!rawPath) {
            throw new Error('Directory path cannot be empty');
        }

        const absPath = isAbsolute(rawPath) ? rawPath : resolve(canonicalWorkspace, rawPath);
        if (!existsSync(absPath)) {
            throw new Error(`Directory does not exist: "${rawPath}"`);
        }

        const stat = statSync(absPath);
        if (!stat.isDirectory()) {
            throw new Error(`Path is not a directory: "${rawPath}"`);
        }

        const canonical = canonicalizePath(absPath);
        if (canonical === canonicalWorkspace) {
            throw new Error('Cannot add primary workspace itself as an associated directory');
        }

        const currentStored = this.storage.getDirectories(canonicalWorkspace);
        const existing = currentStored.find(d => canonicalizePath(d.path) === canonical);
        if (existing) {
            return {
                path: existing.path,
                alias: existing.alias,
                description: existing.description,
                readOnly: existing.readOnly,
                addedAt: existing.addedAt,
                source: 'dynamic'
            };
        }

        const baseName = basename(canonical) || 'dir';
        const existingAliases = new Set(currentStored.map(d => d.alias));
        let uniqueAlias = (options.alias?.trim() || baseName).replace(/[^a-zA-Z0-9_-]/g, '-');
        let counter = 1;
        const baseAlias = uniqueAlias;
        while (existingAliases.has(uniqueAlias)) {
            uniqueAlias = `${baseAlias}-${counter}`;
            counter++;
        }

        const storedEntry: StoredDirectoryEntry = {
            path: canonical,
            alias: uniqueAlias,
            ...(options.description ? { description: options.description.trim() } : {}),
            readOnly: options.readOnly ?? false,
            addedAt: Date.now()
        };

        this.storage.addDirectory(canonicalWorkspace, storedEntry);

        return {
            ...storedEntry,
            source: 'dynamic'
        };
    }

    async removeDirectoryFromWorkspace(workspacePath: string, pathOrAlias: string): Promise<boolean> {
        const canonicalWorkspace = canonicalizePath(workspacePath);
        const target = pathOrAlias.trim();
        if (!target) return false;

        return this.storage.removeDirectory(canonicalWorkspace, target);
    }

    list(sessionId?: string): readonly LinkedDirectory[] {
        return Array.from(this.currentEntries(sessionId).values());
    }

    // Отключение псевдонима в сессии не отменяет сохраненный владельцем запрет записи.
    listForWrite(sessionId?: string): readonly LinkedDirectory[] {
        return Array.from(this.currentEntries(sessionId, true).values());
    }

    get(pathOrAlias: string, sessionId?: string): LinkedDirectory | undefined {
        const map = this.currentEntries(sessionId);
        const canonical = canonicalizePath(pathOrAlias);
        const direct = map.get(canonical);
        if (direct) return direct;

        for (const entry of map.values()) {
            if (entry.alias === pathOrAlias || entry.path === pathOrAlias) {
                return entry;
            }
        }
        return undefined;
    }

    async add(options: AddDirectoryOptions, sessionId?: string): Promise<LinkedDirectory> {
        const rawPath = options.path.trim();
        if (!rawPath) {
            throw new Error('Directory path cannot be empty');
        }

        const primary = this.getPrimaryPath(sessionId);
        const absPath = isAbsolute(rawPath) ? rawPath : resolve(primary, rawPath);
        if (!existsSync(absPath)) {
            throw new Error(`Directory does not exist: "${rawPath}"`);
        }

        const stat = statSync(absPath);
        if (!stat.isDirectory()) {
            throw new Error(`Path is not a directory: "${rawPath}"`);
        }

        const canonical = canonicalizePath(absPath);
        if (sessionId) this.unlinked.get(sessionId)?.delete(canonical);
        const map = this.currentEntries(sessionId, true);

        const existing = map.get(canonical);
        if (existing) {
            return existing;
        }

        const baseName = basename(canonical) || 'workspace-dir';
        const desiredAlias = (options.alias?.trim() || baseName).replace(/[^a-zA-Z0-9_-]/g, '-');
        const uniqueAlias = this.ensureUniqueAlias(desiredAlias, map);

        const entry: LinkedDirectory = {
            path: canonical,
            alias: uniqueAlias,
            ...(options.description ? { description: options.description.trim() } : {}),
            readOnly: options.readOnly ?? false,
            addedAt: Date.now(),
            source: 'dynamic'
        };

        if (sessionId) {
            this.getSessionMap(sessionId).set(canonical, entry);
        } else {
            this.storage.addDirectory(primary, {
                path: entry.path,
                alias: entry.alias,
                ...(entry.description ? { description: entry.description } : {}),
                readOnly: entry.readOnly,
                addedAt: entry.addedAt
            });
        }

        return entry;
    }

    async remove(pathOrAlias: string, sessionId?: string): Promise<boolean> {
        const target = pathOrAlias.trim();
        if (!target) return false;

        const map = this.getSessionMap(sessionId);
        const entry = this.get(target, sessionId);
        if (!entry) return false;

        // Primary directory cannot be removed
        if (entry.source === 'primary' || entry.alias === 'primary') {
            throw new Error(`Cannot remove primary workspace root: "${entry.path}"`);
        }

        if (!sessionId && entry.source === 'dynamic') return this.storage.removeDirectory(this.defaultPrimaryPath, entry.path);
        const removed = map.delete(entry.path);
        if (!sessionId) return removed;
        const saved = removed ? this.currentEntries(sessionId, true).get(entry.path) : entry;
        if (saved) {
            const paths = this.unlinked.get(sessionId) ?? new Map<string, number>();
            paths.set(entry.path, saved.addedAt);
            this.unlinked.set(sessionId, paths);
        }
        return true;
    }

    resolvePath(target: string, sessionId?: string): string {
        const trimmed = target.trim();
        if (!trimmed) return trimmed;

        // Support alias prefixes: [docs]/guide.md or docs:guide.md
        const bracketMatch = /^\[([^\]]+)\][/\\]?(.*)$/.exec(trimmed);
        if (bracketMatch) {
            const alias = bracketMatch[1] ?? '';
            const relativePart = bracketMatch[2] ?? '';
            const entry = this.get(alias, sessionId);
            if (entry) {
                return canonicalizePath(resolve(entry.path, relativePart));
            }
        }

        const colonMatch = /^([a-zA-Z0-9_-]+):(.*)$/.exec(trimmed);
        if (colonMatch) {
            const alias = colonMatch[1] ?? '';
            const relativePart = colonMatch[2] ?? '';
            const entry = this.get(alias, sessionId);
            if (entry) {
                return canonicalizePath(resolve(entry.path, relativePart));
            }
        }

        return canonicalizePath(resolve(this.getPrimaryPath(sessionId), trimmed));
    }

    isUnderWorkspace(targetPath: string, sessionId?: string): boolean {
        const list = this.list(sessionId);
        for (const dir of list) {
            if (isSubPath(targetPath, dir.path)) {
                return true;
            }
        }
        return false;
    }

    isReadOnly(targetPath: string, sessionId?: string): boolean {
        const list = this.listForWrite(sessionId);
        const primary = list.find(dir => dir.source === 'primary');
        for (const dir of list) {
            const readOnlyParentOfPrimary =
                primary !== undefined && isSubPath(primary.path, dir.path) && isSubPath(targetPath, primary.path);
            if (dir.readOnly && !readOnlyParentOfPrimary && isSubPath(targetPath, dir.path)) {
                return true;
            }
        }
        return false;
    }
}
