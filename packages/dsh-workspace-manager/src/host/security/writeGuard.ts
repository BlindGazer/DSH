import type { Context } from '@deepseek-ai/cordis';
import type { ExecHostRegistry } from '@deepseek-ai/dsh-exec-host';
import type { FsTarget } from '@deepseek-ai/dsh-fs';
import { ExecHostFiles } from '@deepseek-ai/dsh-fs-exec-host';
import { parsePatch } from '@deepseek-ai/dsh-fs-patch';
import type { ToolDispatchExecution } from '@deepseek-ai/dsh-tools';
import type { WorkingDirectoryService } from '@deepseek-ai/dsh-working-directory';
import type { LinkedDirectory, WorkspaceDirectoriesService } from '../../shared/models/WorkspaceDirectories.ts';

interface WriteDirectories extends Pick<WorkspaceDirectoriesService, 'setPrimary'> {
    listForWrite(sessionId?: string): readonly LinkedDirectory[];
}

function writePaths(exec: ToolDispatchExecution): string[] {
    // Реестр RC1 меняет имя при привязке машины. Суффикс имени сам по себе не определяет инструмент.
    let definition = exec.definition;
    while (definition?.origin) definition = definition.origin;
    const name = definition?.name ?? exec.name;
    const args = exec.arguments;
    if (name !== 'apply_patch') {
        if (!['write', 'edit', 'write_file', 'edit_file'].includes(name)) return [];
        if (args && typeof args === 'object') {
            const path = 'file_path' in args ? args.file_path : 'path' in args ? args.path : 'target' in args ? args.target : undefined;
            if (typeof path === 'string' && path.trim() && !path.includes('\0')) return [path];
        }
        throw new Error('Access Denied: missing or invalid file path.');
    }
    if (!args || typeof args !== 'object' || !('input' in args) || typeof args.input !== 'string') {
        throw new Error('Access Denied: missing apply_patch input.');
    }
    const paths = parsePatch(args.input).flatMap(op =>
        op.kind === 'update' && op.moveTo !== undefined ? [op.path, op.moveTo] : [op.path]
    );
    if (!paths.length || paths.some(path => !path.trim() || path.includes('\0'))) throw new Error('Access Denied: invalid patch target.');
    return paths;
}

// Регистрация функций привязана к экземпляру службы, а не к отдельному вызову инструмента.
const providers = new WeakMap<ExecHostRegistry, ExecHostFiles>();

async function checkRemote(ctx: Context, exec: ToolDispatchExecution, paths: readonly string[], protectedRoots: boolean): Promise<void> {
    const registry = ctx.get('execHosts');
    const host = exec.host;
    if (!registry || !host) throw new Error('Access Denied: execution host unavailable.');
    let provider = providers.get(registry);
    if (!provider) {
        provider = new ExecHostFiles(registry);
        providers.set(registry, provider);
    }
    const fs = provider.files(registry.handle(host.id));
    const options = { ...(host.cwd === undefined ? {} : { cwd: host.cwd }), signal: exec.signal };
    for (const path of paths) {
        const target = await fs.resolve(path, options);
        if (!fs.processPath(target)) throw new Error('Access Denied: unresolved execution host path.');
    }
    // У ExecHostFiles нет отображения каталогов Host. Совпадение строк путей на разных машинах ничего не доказывает.
    if (protectedRoots) throw new Error('Access Denied: cannot map read-only workspace directories to the execution host.');
}

type TargetCheck = (target: FsTarget) => void;

async function checkWriteTargets(ctx: Context, exec: ToolDispatchExecution, service: WriteDirectories): Promise<TargetCheck | undefined> {
    const paths = writePaths(exec);
    if (!paths.length) return;
    const { agent, signal } = exec;
    const session = agent?.session;
    if (session?.header.cwd !== undefined) service.setPrimary(session.header.cwd, session.id);
    const entries = service.listForWrite(session?.id);
    const protectedDirs = entries.filter(dir => dir.readOnly);
    if (exec.host) {
        await checkRemote(ctx, exec, paths, protectedDirs.length > 0);
        return;
    }

    const fs = ctx.get('fs');
    if (!fs) throw new Error('Access Denied: filesystem unavailable.');
    let cwd: string | undefined;
    if (agent) {
        const workingDirectory: WorkingDirectoryService | undefined = ctx.get('workingDirectory');
        if (!workingDirectory) throw new Error('Access Denied: working directory unavailable.');
        cwd = await workingDirectory.ensure(agent, signal);
        if (!cwd) throw new Error('Access Denied: unresolved working directory.');
    }
    const options = { ...(cwd === undefined ? {} : { cwd }), signal };
    const mapped = async (path: string): Promise<FsTarget> => {
        const root = fs.processPathFromHostPath(path);
        if (!root) throw new Error('Access Denied: cannot map workspace directory to the active filesystem.');
        return fs.resolve(root, { signal });
    };
    const roots = await Promise.all(protectedDirs.map(dir => mapped(dir.path)));
    const project = entries.find(dir => dir.source === 'primary');
    const primary = project && roots.length ? await mapped(project.path) : undefined;
    const check: TargetCheck = target => {
        for (const root of roots) {
            if (!fs.contains(root, target)) continue;
            if (primary && fs.contains(root, primary) && fs.contains(primary, target)) continue;
            throw new Error(`Access Denied: Path "${target.displayPath}" is inside a read-only workspace directory.`);
        }
    };
    for (const path of paths) check(await fs.resolve(path, options));
    return roots.length ? check : undefined;
}

export function registerWriteGuard(ctx: Context, service: WriteDirectories): void {
    // После подтверждения RC1 заново определяет cwd, передавая тот же объект вызова в события файловой службы.
    const checks = new WeakMap<object, TargetCheck>();
    ctx.on('tools/execute', async (execution, next) => {
        const check = await checkWriteTargets(ctx, execution, service);
        if (!check) return next();
        checks.set(execution, check);
        try {
            return await next();
        } finally {
            checks.delete(execution);
        }
    });
    async function guard<T>(target: FsTarget, actor: object | undefined, next: () => T | Promise<T>): Promise<T> {
        if (actor) checks.get(actor)?.(target);
        return next();
    }
    ctx.on('fs/write-intent', guard, { prepend: true });
    ctx.on('fs/edit-intent', guard, { prepend: true });
    ctx.on('fs/delete-intent', guard, { prepend: true });
}
