import type { Context } from '@deepseek-ai/cordis';
import type { ExecHostRegistry } from '@deepseek-ai/dsh-exec-host';
import type { FsTarget } from '@deepseek-ai/dsh-fs';
import { ExecHostFiles } from '@deepseek-ai/dsh-fs-exec-host';
import { parsePatch } from '@deepseek-ai/dsh-fs-patch';
import type { ToolDispatchExecution } from '@deepseek-ai/dsh-tools';
import type { WorkingDirectoryService } from '@deepseek-ai/dsh-working-directory';
import type { WorkspaceDirectoriesService, WriteDirectory } from '../../shared/models/WorkspaceDirectories.ts';

type WriteDirectories = Pick<WorkspaceDirectoriesService, 'setPrimary' | 'listForWrite'>;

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

async function checkRemote(ctx: Context, exec: ToolDispatchExecution, paths: readonly string[]): Promise<void> {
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
}

type TargetCheck = (target: FsTarget) => void;

async function loadRestrictions(
    ctx: Context,
    exec: ToolDispatchExecution,
    entries: readonly WriteDirectory[]
): Promise<TargetCheck | undefined> {
    const protectedDirs = entries.filter(dir => dir.readOnly);
    if (!protectedDirs.length) return;
    // У ExecHostFiles нет отображения каталогов Host. Совпадение строк путей на разных машинах ничего не доказывает.
    if (exec.host) throw new Error('Access Denied: cannot map read-only workspace directories to the execution host.');
    const fs = ctx.get('fs');
    if (!fs) throw new Error('Access Denied: filesystem unavailable.');
    const mapped = async (path: string): Promise<FsTarget> => {
        const root = fs.processPathFromHostPath(path);
        if (!root) throw new Error('Access Denied: cannot map workspace directory to the active filesystem.');
        return fs.resolve(root, { signal: exec.signal });
    };
    const roots = await Promise.all(
        protectedDirs.map(async dir => ({ root: await mapped(dir.path), allowNestedProject: dir.allowNestedProject }))
    );
    const project = entries.find(dir => dir.source === 'primary');
    const primary = project ? await mapped(project.path) : undefined;
    return target => {
        for (const { root, allowNestedProject } of roots) {
            if (!fs.contains(root, target)) continue;
            if (allowNestedProject && primary && !fs.contains(primary, root) && fs.contains(root, primary) && fs.contains(primary, target))
                continue;
            throw new Error(`Access Denied: Path "${target.displayPath}" is inside a read-only workspace directory.`);
        }
    };
}

async function checkLocalPaths(
    ctx: Context,
    exec: ToolDispatchExecution,
    paths: readonly string[],
    check: TargetCheck | undefined,
    stage: 'dispatch' | 'intent'
): Promise<void> {
    const fs = ctx.get('fs');
    if (!fs) throw new Error('Access Denied: filesystem unavailable.');
    const { agent, signal } = exec;
    let cwd: string | undefined;
    if (agent) {
        const workingDirectory: WorkingDirectoryService | undefined = ctx.get('workingDirectory');
        if (!workingDirectory) throw new Error('Access Denied: working directory unavailable.');
        // Перед intent сам инструмент RC1 уже вызвал ensure и зафиксировал восстановленный каталог.
        cwd = stage === 'dispatch' ? await workingDirectory.ensure(agent, signal) : workingDirectory.get(agent.session);
        if (!cwd) throw new Error('Access Denied: unresolved working directory.');
    }
    const options = { ...(cwd === undefined ? {} : { cwd }), signal };
    for (const path of paths) {
        const target = await fs.resolve(path, options);
        check?.(target);
    }
}

export function registerWriteGuard(ctx: Context, service: WriteDirectories): void {
    const checks = new WeakMap<object, (target: FsTarget) => Promise<void>>();
    ctx.on('tools/execute', async (execution, next) => {
        const paths = writePaths(execution);
        if (!paths.length) return next();
        const session = execution.agent?.session;
        const cwd = session && (ctx.get('workingDirectory')?.get(session) ?? session.header.cwd);
        if (session && cwd !== undefined) service.setPrimary(cwd, session.id);
        const directories = () => service.listForWrite(session?.id);
        const initial = directories();
        if (execution.host) await checkRemote(ctx, execution, paths);
        let check = await loadRestrictions(ctx, execution, initial);
        if (!execution.host) await checkLocalPaths(ctx, execution, paths, check, 'dispatch');

        // За время запроса повышения прав могут измениться и cwd, и даже изначально пустой список запретов.
        let planned: FsTarget[] | undefined = [];
        checks.set(execution, async target => {
            if (planned?.length === 0) {
                check = await loadRestrictions(ctx, execution, directories());
                if (!execution.host && paths.length > 1) await checkLocalPaths(ctx, execution, paths, check, 'intent');
            } else if (planned && planned[0]?.targetKey === target.targetKey) {
                // RC1 повторяет первый intent перед записью: проверяем все фактические цели из предварительного прохода.
                check = await loadRestrictions(ctx, execution, directories());
                if (check) {
                    for (const path of planned) check(path);
                }
                planned = undefined;
            }
            check?.(target);
            planned?.push(target);
        });
        try {
            return await next();
        } finally {
            checks.delete(execution);
        }
    });
    async function guard<T>(target: FsTarget, actor: object | undefined, next: () => T | Promise<T>): Promise<T> {
        const check = actor && checks.get(actor);
        if (check) await check(target);
        return next();
    }
    ctx.on('fs/write-intent', guard, { prepend: true });
    ctx.on('fs/edit-intent', guard, { prepend: true });
    ctx.on('fs/delete-intent', guard, { prepend: true });
}
