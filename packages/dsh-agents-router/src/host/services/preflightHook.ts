import path from 'node:path';
import { FILE_ERROR } from '../../shared/constants/index.ts';

type HookState = Parameters<typeof refreshState>[2];
type HookStore = Parameters<typeof refreshState>[1];

export interface PreflightContext extends RouterHostContext {
    readonly workingDirectory: RouterHostContext['workingDirectory'] & { ensure(agent: RouterAgent, signal: AbortSignal): Promise<string> };
    readonly tools: { get(name: string, agent: RouterAgent): PreflightExec['definition'] };
    readonly fs: FileSystem | undefined;
    readonly execHosts: ExecHostRegistry | undefined;
}

type HookNext<TResult> = () => Promise<TResult>;
type HookDenyResult = ReturnType<typeof denyCalls> | { kind: 'cancel' };

import type { ExecHostRegistry } from '@deepseek-ai/dsh-exec-host';
import type { FileSystem, FsTarget } from '@deepseek-ai/dsh-fs';
import { ExecHostFiles } from '@deepseek-ai/dsh-fs-exec-host';
import { recordAudit, shouldSkipBatchAudit } from './auditLogger.ts';
import { matchInstructionRedirect, resolveInstructionDestination } from './instructionRedirection.ts';
import { fileBatch, fileToolName, isFileTool, type PreflightExec, relativeInside } from './preflight.ts';
import { renderRules, selectRules } from './ruleSelector.ts';
import type { PendingFeedback, RouterAgent, RouterHostContext } from './sessionController.ts';
import { denyCalls, feedbackKey, historyHasRule, preflightDenial, preflightEvent, refreshState } from './sessionController.ts';

function targetId(target: FsTarget): string {
    return JSON.stringify([target.targetKey, target.displayPath]);
}

// У чтения нет события до доступа к файлу. Сверяем цель после подтверждения, перед передачей управления инструменту.
export class PreflightTargets {
    private readonly reads = new WeakMap<object, () => Promise<FsTarget>>();
    private readonly checked = new WeakMap<object, Set<string>>();

    remember(exec: PreflightExec, target: FsTarget, resolve: () => Promise<FsTarget>): void {
        const paths = this.checked.get(exec) ?? new Set<string>();
        paths.add(targetId(target));
        this.checked.set(exec, paths);
        const name = fileToolName(exec.name, exec.definition);
        if (name === 'read' || name === 'read_image' || (name === 'str_replace_editor' && exec.arguments.command === 'view'))
            this.reads.set(exec, resolve);
    }

    readonly dispatch = async <T>(exec: object, next: () => Promise<T>): Promise<T> => {
        const resolve = this.reads.get(exec);
        if (resolve) return this.intent(await resolve(), exec, next);
        return next();
    };

    // Для записи RC1 может восстановить другой каталог уже внутри инструмента, после отдельного подтверждения.
    readonly intent = async <T>(target: FsTarget, actor: object | undefined, next: () => T | Promise<T>): Promise<T> => {
        const checked = actor && this.checked.get(actor);
        if (checked && !checked.has(targetId(target)))
            throw new Error('agents-router: file target changed after preflight; re-plan the operation.');
        return next();
    };
}

export function createPreflightHook<TResult>(
    ctx: PreflightContext,
    store: HookStore,
    states: Map<string, HookState>,
    feedbackByStep: WeakMap<object, Map<string, PendingFeedback>>,
    targets: PreflightTargets
): (exec: PreflightExec, next: HookNext<TResult>) => Promise<TResult | HookDenyResult> {
    const providers = new WeakMap<ExecHostRegistry, ExecHostFiles>();
    return async (exec, next) => {
        if (!isFileTool(fileToolName(exec.name, exec.definition))) return next();
        const agent = exec.agent;
        if (!agent) return next();
        const state = states.get(agent.id);
        if (!state) return next();
        const rootCallId = exec.rootCallId ?? exec.callId;
        if (exec.signal.aborted) return { kind: 'cancel' };
        const blocked = exec.parent && state.blockedRoots.get(rootCallId);
        if (blocked) return preflightDenial(blocked);

        // Отмененные соседи могут не получить post-execute. Записи живут не дольше шага.
        const step = exec.toolStep ?? exec.signal;
        const pendingFeedback = feedbackByStep.get(step) ?? new Map<string, PendingFeedback>();
        feedbackByStep.set(step, pendingFeedback);
        const pending = pendingFeedback.get(feedbackKey(agent.id, exec.callId));
        if (pending) return preflightDenial(pending.reason);
        const batch = fileBatch(agent, exec, name => ctx.tools.get(name, agent));
        const calls = batch.calls;
        const batchKey = calls
            .map(call => call.callId)
            .toSorted()
            .join('|');
        const paths = new Set<string>();
        const currentPaths: string[] = [];
        const stopped = exec.parent
            ? 'This nested file call was not run. Earlier program calls were not rolled back.'
            : 'No file call in the batch was run.';
        try {
            if (batch.error) throw new Error(batch.error);
            const { signal } = exec;
            let cwd: string | undefined;
            for (const call of calls) {
                signal.throwIfAborted();
                if (call.host) {
                    const registry = ctx.execHosts;
                    if (!registry) throw new Error('execution host unavailable');
                    let provider = providers.get(registry);
                    if (!provider) {
                        provider = new ExecHostFiles(registry);
                        providers.set(registry, provider);
                    }
                    const fs = provider.files(registry.handle(call.host.id));
                    const options = { signal, ...(call.host.cwd === undefined ? {} : { cwd: call.host.cwd }) };
                    for (const raw of call.paths) {
                        const target = await fs.resolve(raw, options);
                        if (!fs.processPath(target)) throw new Error('unresolved execution host path');
                        if (call.callId === exec.callId)
                            targets.remember(exec, target, () => fs.resolve(raw, { ...options, signal: exec.signal }));
                    }
                    // Удаленная машина имеет отдельное пространство путей, даже если имена каталогов совпадают.
                    continue;
                }
                const fs = ctx.fs;
                const root = fs?.processPathFromHostPath(state.projectRoot);
                if (!fs || !root || !path.isAbsolute(root)) throw new Error('cannot map project to the active filesystem');
                const options: { signal: AbortSignal; cwd?: string } = { signal };
                if (call.name !== 'str_replace_editor') {
                    cwd ??= await ctx.workingDirectory.ensure(agent, signal);
                    if (!cwd || !path.isAbsolute(cwd)) throw new Error('unresolved working directory');
                    options.cwd = cwd;
                }
                for (const raw of call.paths) {
                    const target = await fs.resolve(raw, options);
                    if (call.callId === exec.callId)
                        targets.remember(exec, target, async () => {
                            const current = ctx.fs;
                            if (!current) throw new Error('active filesystem unavailable');
                            const directory =
                                call.name === 'str_replace_editor' ? {} : { cwd: await ctx.workingDirectory.ensure(agent, exec.signal) };
                            return current.resolve(raw, { ...directory, signal: exec.signal });
                        });
                    for (const absolute of [target.displayPath, fs.processPath(target)]) {
                        if (!path.isAbsolute(absolute)) throw new Error('unresolved project path');
                        const relative = relativeInside(root, absolute);
                        if (relative === undefined) continue;
                        paths.add(relative);
                        if (call.callId === exec.callId) currentPaths.push(relative);
                    }
                }
            }
        } catch (error) {
            if (exec.signal.aborted) return { kind: 'cancel' };
            const message = error instanceof Error ? error.message : String(error);
            const reason = `agents-router could not safely preflight this file-call batch: ${message}. ${stopped}`;
            await recordAudit(state, store, {
                event: preflightEvent('preflight_intercept', exec.name, paths, calls),
                preflight: `denied: ${FILE_ERROR} (${message})`
            });
            return denyCalls(calls, exec, pendingFeedback, state, reason);
        }
        if (!paths.size) return next();

        const previousPaths = state.activePaths;
        let persisted: Awaited<ReturnType<HookStore['updateSession']>>;
        try {
            persisted = await store.updateSession(state.sessionId, state.projectRoot, session => ({
                ...session,
                activePaths: [...new Map([...state.activePaths, ...paths].map(value => [value.toLowerCase(), value])).values()]
            }));
        } catch (error) {
            const reason = `agents-router could not persist the project workset; file operation denied: ${error instanceof Error ? error.message : String(error)}`;
            await recordAudit(state, store, {
                event: preflightEvent('preflight_intercept', exec.name, paths, calls),
                preflight: `denied: ${FILE_ERROR} (workset persistence failed)`
            });
            return denyCalls(calls, exec, pendingFeedback, state, reason);
        }
        state.activePaths = persisted.state.activePaths;
        state.forceEmptyWorkset = false;

        let addedPaths: string[] = [];
        try {
            await refreshState(ctx, store, state);
            addedPaths = state.activePaths.filter(item => !previousPaths.includes(item));
        } catch (error) {
            const reason = `agents-router could not refresh project instructions; file operation denied: ${error instanceof Error ? error.message : String(error)}`;
            await recordAudit(state, store, {
                event: preflightEvent('preflight_intercept', exec.name, paths, calls),
                preflight: `denied: ${FILE_ERROR} (refresh failed)`
            });
            return denyCalls(calls, exec, pendingFeedback, state, reason);
        }
        const snapshot = state.snapshot;
        let worksetChange = `+added: [${addedPaths.join(', ')}] | total: ${state.activePaths.length}`;

        if (!snapshot) {
            const reason = 'agents-router could not inspect project rules; file operation denied.';
            await recordAudit(state, store, {
                event: preflightEvent('preflight_intercept', exec.name, paths, calls),
                workset: worksetChange,
                preflight: `denied: ${FILE_ERROR} (project discovery unavailable)`
            });
            return denyCalls(calls, exec, pendingFeedback, state, reason);
        }

        if (!snapshot.rulesComplete) {
            const reason =
                'agents-router could not read all configured project rules; file operation denied until rule discovery succeeds.';
            await recordAudit(state, store, {
                event: preflightEvent('preflight_intercept', exec.name, paths, calls),
                workset: worksetChange,
                preflight: `denied: ${FILE_ERROR} (rule discovery incomplete)`
            });
            return denyCalls(calls, exec, pendingFeedback, state, reason);
        }

        let redirectPath: string | undefined;
        const redirectEnabled = state.settings.redirectRootInstructionFiles || state.settings.redirectInstructionDirectories;
        if (exec.name === 'read' && redirectEnabled && snapshot.areasConfigValid) {
            const relativeTarget = matchInstructionRedirect(currentPaths, state.settings);
            if (relativeTarget) {
                paths.add(`agents/${relativeTarget}`);
                try {
                    redirectPath = await resolveInstructionDestination(state.projectRoot, relativeTarget);
                } catch (error) {
                    const reason = `agents-router could not safely redirect this read to agents/${relativeTarget}; file operation denied: ${error instanceof Error ? error.message : String(error)}`;
                    await recordAudit(state, store, {
                        event: preflightEvent('preflight_intercept', exec.name, paths, calls),
                        workset: worksetChange,
                        preflight: `denied: ${FILE_ERROR} (instruction destination unavailable or unsafe)`
                    });
                    return denyCalls(calls, exec, pendingFeedback, state, reason);
                }
                const destinationRelative = path.relative(state.projectRoot, redirectPath).split(path.sep).join('/');
                paths.add(destinationRelative);
                if (!state.activePaths.some(value => value.toLowerCase() === destinationRelative.toLowerCase())) {
                    try {
                        persisted = await store.updateSession(state.sessionId, state.projectRoot, session => ({
                            ...session,
                            activePaths: [
                                ...new Map(
                                    [...session.activePaths, destinationRelative].map(value => [value.toLowerCase(), value])
                                ).values()
                            ]
                        }));
                    } catch (error) {
                        const reason = `agents-router could not persist the redirected project path; file operation denied: ${error instanceof Error ? error.message : String(error)}`;
                        await recordAudit(state, store, {
                            event: preflightEvent('preflight_intercept', exec.name, paths, calls),
                            workset: worksetChange,
                            preflight: `denied: ${FILE_ERROR} (redirected workset persistence failed)`
                        });
                        return denyCalls(calls, exec, pendingFeedback, state, reason);
                    }
                    state.activePaths = persisted.state.activePaths;
                    state.rules = selectRules(snapshot, state.activePaths);
                    state.text = renderRules(state.rules);
                    addedPaths = state.activePaths.filter(item => !previousPaths.includes(item));
                    worksetChange = `+added: [${addedPaths.join(', ')}] | total: ${state.activePaths.length}`;
                }
            }
        }

        const continueWithRedirect = async () => {
            if (!redirectPath) return next();
            try {
                exec.arguments = { ...exec.arguments, file_path: redirectPath };
                if (exec.arguments.file_path !== redirectPath) throw new Error('the tool arguments are immutable');
            } catch (error) {
                const reason = `agents-router could not safely apply the redirected file path; file operation denied: ${error instanceof Error ? error.message : String(error)}`;
                await recordAudit(state, store, {
                    event: preflightEvent('preflight_intercept', exec.name, paths, calls),
                    workset: worksetChange,
                    preflight: `denied: ${FILE_ERROR} (argument rewrite failed)`
                });
                return denyCalls(calls, exec, pendingFeedback, state, reason);
            }
            return next();
        };

        const applicable = selectRules(snapshot, [...paths]);
        const missing = applicable.filter(rule => !historyHasRule(agent.session, rule));
        if (missing.length) {
            const sources = missing.map(rule => `${rule.sourcePath} (${rule.hash?.slice(0, 12) ?? ''})`).join(', ');
            const reason = `agents-router loaded new or changed instructions for this file-call batch: ${sources}. ${stopped} Review the current runtime context and re-plan before retrying.`;
            await recordAudit(state, store, {
                event: preflightEvent('preflight_intercept', exec.name, paths, calls),
                workset: worksetChange,
                preflight: `denied: ${FILE_ERROR} (new instructions injected)`
            });
            return denyCalls(calls, exec, pendingFeedback, state, reason);
        }
        if (shouldSkipBatchAudit(state, batchKey, addedPaths, missing.length > 0, Boolean(batch.error))) return continueWithRedirect();
        await recordAudit(state, store, {
            event: preflightEvent('file_preflight', exec.name, addedPaths, calls),
            workset: worksetChange,
            preflight: 'preflight: ok',
            diagnostics: [...state.runtimeDiagnostics.values()],
            batchKey
        });
        return continueWithRedirect();
    };
}
