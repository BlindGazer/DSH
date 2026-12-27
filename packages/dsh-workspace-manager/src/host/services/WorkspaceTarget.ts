import { randomUUID } from 'node:crypto';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { Context } from '@deepseek-ai/cordis';
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace';
import { isHarnessProfilePath } from './pathUtils.ts';

export interface WorkspaceTarget {
    readonly workspaceId: WorkspaceId;
    readonly path: string;
    readonly identity: string;
}

// DSH сохраняет канонический путь. Новая ссылка на его месте не меняет выбор пользователя.
export function pathIdentity(path: string, kind: 'directory' | 'file'): string | undefined {
    try {
        if (!isAbsolute(path) || realpathSync.native(path) !== path || isHarnessProfilePath(path)) return undefined;
        const stats = statSync(path, { bigint: true });
        if (kind === 'directory' ? !stats.isDirectory() : !stats.isFile()) return undefined;
        accessSync(path, kind === 'directory' ? constants.R_OK | constants.X_OK : constants.R_OK);
        const identity = `${stats.dev}:${stats.ino}:${stats.birthtimeNs}`;
        return kind === 'directory' ? identity : `${identity}:${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}`;
    } catch {
        return undefined;
    }
}

export function workspaceTarget(registry: Context['workspaceRegistry'], id: string): WorkspaceTarget | undefined {
    try {
        const workspace = registry.get(id as WorkspaceId);
        if (!workspace || workspace.id !== id) return undefined;
        const environment = workspace.defaultEnvironmentId;
        const path = registry.environments.mainDirectory(environment);
        const directory = pathIdentity(path, 'directory');
        if (directory === undefined) return undefined;
        return { workspaceId: workspace.id, path, identity: JSON.stringify([id, environment, path, directory]) };
    } catch {
        return undefined;
    }
}

// Независимые окна не замещают выбор друг друга. Закрытие окна не требует запроса для освобождения снимка.
export class WorkspaceSelections<T> {
    private readonly entries = new Map<string, { identity: string; value: T }>();

    save(target: WorkspaceTarget, value: T): string {
        if (this.entries.size >= 128) {
            const oldest = this.entries.keys().next();
            if (!oldest.done) this.entries.delete(oldest.value);
        }
        const token = randomUUID();
        this.entries.set(token, { identity: target.identity, value });
        return token;
    }

    get(target: WorkspaceTarget, token: string): T | undefined {
        const entry = this.entries.get(token);
        return entry?.identity === target.identity ? entry.value : undefined;
    }
}
