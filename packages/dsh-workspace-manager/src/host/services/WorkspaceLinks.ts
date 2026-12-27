import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { WorkspacePermissions } from '../../shared/models/WorkspacePermissions.ts';
import { type AddirStorage, type StoredDirectoryEntry, type StoredWorkspaceMap, validId } from './AddirStorage.ts';
import { canonicalizePath } from './pathUtils.ts';
import { pathIdentity } from './WorkspaceTarget.ts';

interface Owner {
    readonly id: string;
    readonly defaultEnvironmentId: string;
}

export interface DirectoryRegistry {
    get(id: string): Owner | undefined;
    list(): readonly Owner[];
    resolveBySession(sessionId: string): Owner | undefined;
    findByMainDirectory(path: string): Promise<readonly Owner[]>;
    readonly environments: {
        mainDirectory(id: string): string;
        get(id: string): { readonly updatedAt: string; readonly resources: readonly { readonly path: string }[] } | undefined;
    };
}

export interface PermissionChange {
    readonly revision: string;
    readonly folders?: readonly { readonly path: string; readonly readOnly: boolean }[];
    readonly confirmRoot?: string;
}

function identity(path: string): string {
    const key = pathIdentity(path, 'directory');
    if (!key) throw new Error('Workspace directory changed or unavailable');
    return key;
}

function owners(registry: DirectoryRegistry, root: string): string[] {
    return registry
        .list()
        .filter(owner => registry.environments.mainDirectory(owner.defaultEnvironmentId) === root)
        .map(owner => owner.id)
        .toSorted();
}

function transfer(data: StoredWorkspaceMap, root: string, id: string): void {
    const entries = data.workspaces[root];
    if (!validId(id) || !entries || Object.hasOwn(data.byId, id))
        throw new Error('Workspace storage conflict; restore a consistent backup.');
    data.byId[id] = entries;
    delete data.workspaces[root];
    data.pending = data.pending.filter(path => path !== root);
}

export class WorkspaceLinks {
    constructor(
        private readonly storage: AddirStorage,
        private readonly source: () => DirectoryRegistry | undefined
    ) {}

    private registry(): DirectoryRegistry {
        const registry = this.source();
        if (!registry) throw new Error('Workspace registry unavailable');
        return registry;
    }

    root(id: string): string {
        const registry = this.registry();
        const workspace = validId(id) && registry.get(id);
        if (!workspace || workspace.id !== id) throw new Error('Unknown workspace');
        return registry.environments.mainDirectory(workspace.defaultEnvironmentId);
    }

    sessionOwner(sessionId: string): string | undefined {
        const registry = this.source();
        if (!registry) {
            if (Object.keys(this.storage.load().byId).length) throw new Error('Cannot verify workspace storage without registry');
            return;
        }
        return registry.resolveBySession(sessionId)?.id;
    }

    // Ошибка поиска и неоднозначность не должны превращаться в автоматическую передачу при следующем запуске.
    async migrate(active = () => true): Promise<void> {
        const registry = this.registry();
        const data = this.storage.load();
        const roots = Object.keys(data.workspaces).filter(root => !data.pending.includes(root));
        if (!roots.length) return;
        const matches = await Promise.all(
            roots.map(async root => {
                try {
                    const key = identity(root);
                    const found = await registry.findByMainDirectory(root);
                    return found.length === 1 ? { id: found[0]?.id, key } : undefined;
                } catch {
                    return undefined;
                }
            })
        );
        if (!active() || registry !== this.registry()) throw new Error('Workspace registry changed');
        roots.forEach((root, index) => {
            const match = matches[index];
            const id = match?.id;
            const current = owners(registry, root);
            if (
                id &&
                current.length === 1 &&
                current[0] === id &&
                !Object.hasOwn(data.byId, id) &&
                this.root(id) === root &&
                pathIdentity(root, 'directory') === match.key
            ) {
                transfer(data, root, id);
            } else data.pending.push(root);
        });
        this.storage.save(data);
        if (data.pending.length)
            console.warn('[workspace-manager] Unresolved directory ownership. Check Access permissions or restore the original workspace.');
    }

    private snapshot(id: string, enforceReadOnly: boolean, data: StoredWorkspaceMap): WorkspacePermissions {
        const registry = this.registry();
        const root = this.root(id);
        const owner = registry.get(id);
        if (!owner) throw new Error('Unknown workspace');
        const environment = registry.environments.get(owner.defaultEnvironmentId);
        if (!environment?.resources.length || environment.resources[0]?.path !== root) throw new Error('Workspace environment unavailable');
        const entries = data.byId[id] ?? [];
        const folders = environment.resources.map(({ path }) => ({
            path,
            primary: path === root,
            readOnly: entries.some(entry => canonicalizePath(entry.path) === path && entry.readOnly)
        }));
        if (new Set(folders.map(folder => folder.path)).size !== folders.length) throw new Error('Duplicate workspace directory');
        const conflicts = Object.keys(data.workspaces).filter(path => canonicalizePath(path) === root);
        const revision = createHash('sha256')
            .update(
                JSON.stringify([
                    id,
                    owner.defaultEnvironmentId,
                    environment,
                    folders.map(folder => identity(folder.path)),
                    enforceReadOnly,
                    entries,
                    conflicts.map(path => [path, data.workspaces[path], owners(registry, path)])
                ])
            )
            .digest('hex');
        return { workspaceId: id, revision, enforceReadOnly, folders, conflicts };
    }

    async permissions(id: string, enforceReadOnly: boolean, change?: PermissionChange, active = () => true): Promise<WorkspacePermissions> {
        if (!active()) throw new Error('Permission request expired');
        this.root(id);
        if (!change) await this.migrate(active);
        const data = this.storage.load();
        const current = this.snapshot(id, enforceReadOnly, data);
        if (!change) return current;
        if (current.revision !== change.revision) throw new Error('Workspace changed; reopen permissions.');
        if (change.confirmRoot !== undefined) {
            const root = change.confirmRoot;
            if (change.folders || !current.conflicts.includes(root) || root !== this.root(id))
                throw new Error('Invalid workspace selection');
            const candidates = await this.registry().findByMainDirectory(root);
            if (!candidates.some(owner => owner.id === id) || this.snapshot(id, enforceReadOnly, data).revision !== current.revision)
                throw new Error('Workspace ownership changed');
            transfer(data, root, id);
        } else {
            if (!change.folders || current.conflicts.length) throw new Error('Resolve workspace ownership before saving');
            const requested = new Map(change.folders.map(folder => [folder.path, folder.readOnly]));
            const extra = current.folders.filter(folder => !folder.primary);
            if (
                requested.size !== change.folders.length ||
                requested.size !== extra.length ||
                extra.some(folder => !requested.has(folder.path))
            )
                throw new Error('Invalid workspace folders');
            const entries = data.byId[id] ?? [];
            for (const folder of extra) {
                const readOnly = requested.get(folder.path);
                if (typeof readOnly !== 'boolean') throw new Error('Invalid permission');
                const saved = entries.filter(entry => canonicalizePath(entry.path) === folder.path);
                for (const entry of saved) entry.readOnly = readOnly;
                if (readOnly && !saved.length)
                    entries.push({ path: folder.path, alias: basename(folder.path), readOnly, addedAt: Date.now(), native: true });
            }
            data.byId[id] = entries;
        }
        if (!active()) throw new Error('Permission request expired');
        this.storage.save(data);
        return this.snapshot(id, enforceReadOnly, data);
    }

    entries(id: string, writing: boolean): StoredDirectoryEntry[] {
        const root = this.root(id);
        const data = this.storage.load(root);
        const registry = this.registry();
        const owner = registry.get(id);
        const environment = owner && registry.environments.get(owner.defaultEnvironmentId);
        if (!environment) throw new Error('Workspace environment unavailable');
        const result = (data.byId[id] ?? []).filter(
            entry => !entry.native || environment.resources.some(folder => folder.path === entry.path) || (writing && entry.readOnly)
        );
        if (writing) result.push(...this.unresolved(data));
        return result;
    }

    // Не выдаём доступ по неподтвержденному пути, но учитываем старые запреты до явного переноса.
    unresolved(data = this.storage.load()): StoredDirectoryEntry[] {
        return Object.values(data.workspaces)
            .flat()
            .filter(entry => entry.readOnly);
    }
}
