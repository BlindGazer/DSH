import { createHash, randomUUID } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import { createHostLogger, createOptionalLogger } from '@kalex/dsh-logger-core';
import type { PendingFeedback, RouterAgent, RouterHostContext, RouterMessage, RouterState } from './sessionController.ts';
import type { SkillHostContext, SkillProviderScope } from './skillsProvider.ts';

interface UserMessageInput {
    readonly content: { readonly type: 'text'; readonly text: string }[];
    readonly source: { readonly kind: string; readonly form: string; readonly summary: string };
}

interface LLMModule {
    readonly createUserMessage?: (payload: UserMessageInput) => RouterMessage;
}

const llmModuleName: string = '@deepseek-ai/dsh-llm';
let createUserMessage = (payload: UserMessageInput): RouterMessage => ({ role: 'user', content: payload.content, source: payload.source });
try {
    const llmMod = (await import(llmModuleName)) as LLMModule;
    if (typeof llmMod.createUserMessage === 'function') createUserMessage = llmMod.createUserMessage;
} catch {
    // Outside live DSH host environment
}

import {
    AREA_CONTEXT,
    AREA_CONTEXT_ORDER,
    DEFAULT_PROJECT_SETTINGS,
    PLUGIN_ID,
    RULE_CONTEXT,
    RULE_CONTEXT_ORDER,
    USAGE_SECTION,
    USAGE_SECTION_ORDER
} from '../../shared/constants/constants.ts';
import { routerRoutes } from '../api/httpRoutes.ts';
import { recordAudit } from './auditLogger.ts';
import { inside } from './discoveryFs.ts';
import { filterInstructionMessages, type InstructionMessage, instructionBase } from './instructionRedirection.ts';
import { createPathTool as makePathTool } from './pathTool.ts';
import { createPreflightHook, type PreflightContext, PreflightTargets } from './preflightHook.ts';
import {
    deleteAuditLog,
    diagnoseRouterPath,
    readAuditLog,
    refreshRouterProject,
    resetRouterWorkset,
    saveRouterSettings,
    updateRouterWorkset
} from './sessionActions.ts';
import {
    claimPendingFeedback,
    currentDirectory,
    readRouterState,
    refreshRuleText,
    refreshState,
    reportDiagnostics
} from './sessionController.ts';
import { registerSkillsProvider } from './skillsProvider.ts';
import { RouterStore } from './store.ts';

interface AbortSignalLike {
    readonly aborted: boolean;
    throwIfAborted(): void;
}

interface PromptContext {
    readonly name: string;
    readonly text?: string;
    readonly interpolate?: boolean;
}

interface PromptAssembly {
    readonly contexts: PromptContext[];
}

interface PreStepDecision {
    readonly kind: string;
    readonly messages: readonly InstructionMessage[];
}

interface RequestRetry {
    readonly kind: 'retry';
    readonly beforeResend?: () => Promise<void>;
}

type RequestFinishAction = RequestRetry | undefined;

interface AgentEvents {
    readonly 'system-prompt/assemble': (
        _assembly: object,
        _context: object,
        next: () => Promise<PromptAssembly>
    ) => Promise<PromptAssembly>;
    readonly 'agent/pre-step': (_payload: object, next: () => Promise<PreStepDecision>) => Promise<PreStepDecision>;
    readonly 'agent/request-finish': (
        payload: { readonly signal: AbortSignal },
        next: () => Promise<RequestFinishAction>
    ) => Promise<RequestFinishAction>;
}

interface PluginAgentContext extends SkillProviderScope {
    readonly systemPrompt: {
        context(value: {
            readonly name: string;
            readonly order: number;
            readonly text: () => string;
            readonly required: boolean;
            readonly interpolate: boolean;
        }): void;
        section(value: { readonly name: string; readonly order: number; readonly interpolate: boolean; readonly text: string }): void;
    };
    readonly tools: { register(tool: ReturnType<typeof makePathTool>): void };
    on<K extends keyof AgentEvents>(event: K, callback: AgentEvents[K], options: { readonly prepend: boolean }): void;
}

interface PluginAgent extends RouterAgent {
    readonly ctx: {
        inject(
            keys: readonly string[],
            action: (scope: PluginAgentContext) => void
        ): {
            dispose(): Promise<void>;
            await(): Promise<object>;
        };
    };
}

interface AgentCreatedEvent {
    readonly agent: PluginAgent;
    readonly source: string;
    readonly signal?: AbortSignalLike;
}

interface ToolExecution {
    readonly agent?: { readonly id: string };
    readonly toolStep?: object;
    readonly signal: AbortSignal;
    readonly callId: string;
    readonly parent?: object;
}

interface ToolExecutionResult {
    readonly additionalContexts?: readonly RouterMessage[];
}

interface DesktopFiles {
    canOpen(): boolean;
    open(request: { readonly action: 'reveal'; readonly path: string }, signal: AbortSignal): Promise<{ readonly opened: true }>;
}

interface ConnectionScope {
    readonly connection: { readonly fetch: { register(route: ReturnType<typeof routerRoutes>[number]): () => Promise<void> } };
    effect(setup: () => () => void, name: string): void;
}

interface PluginEvents {
    readonly 'agent/created': (payload: AgentCreatedEvent) => Promise<void>;
    readonly 'agent/disposed': (payload: { readonly agent: RouterAgent }) => void;
    readonly 'fs/write-intent': PreflightTargets['intent'];
    readonly 'fs/edit-intent': PreflightTargets['intent'];
    readonly 'fs/delete-intent': PreflightTargets['intent'];
    readonly 'tools/pre-execute': ReturnType<typeof createPreflightHook>;
    readonly 'tools/execute': PreflightTargets['dispatch'];
    readonly 'tools/post-execute': (
        exec: ToolExecution,
        result: object,
        next: () => Promise<ToolExecutionResult>
    ) => Promise<ToolExecutionResult>;
    readonly 'tools/result': (exec: ToolExecution) => void;
}

interface AgentBinding {
    ready: Promise<void>;
    dispose?: () => Promise<void>;
}

interface PluginContext extends RouterHostContext {
    readonly skills: RouterHostContext['skills'] & SkillHostContext['skills'];
    effect(setup: () => () => Promise<void>, name: string): void;
    readonly workingDirectory: PreflightContext['workingDirectory'];
    readonly tools: PreflightContext['tools'];
    get(name: 'fs'): PreflightContext['fs'];
    get(name: 'execHosts'): PreflightContext['execHosts'];
    get(name: 'desktopFiles'): DesktopFiles | undefined;
    get(name: 'toolExecHosts'): { readonly localAlias: string } | undefined;
    get(name: 'agentPresets'): { composedPreset(ctx: PluginAgent['ctx']): string | undefined } | undefined;
    readonly agents: { list(): PluginAgent[] };
    on<K extends keyof PluginEvents>(event: K, callback: PluginEvents[K], options?: { readonly prepend: boolean }): void;
    inject(keys: readonly string[], action: (scope: ConnectionScope) => void): void;
}

export const name = PLUGIN_ID;
export const inject = ['agents', 'tools', 'skills', 'systemPrompt', 'workingDirectory'];

export async function apply(ctx: PluginContext): Promise<void> {
    // Нужен экземпляр Host: связь агента с пресетом хранится в самом модуле DSH.
    const scopeModule: string = '@deepseek-ai/dsh-scope';
    const scopes: { scopeParentOf(agent: PluginAgent): object | undefined } | undefined = await import(scopeModule).catch(() => undefined);
    const store = new RouterStore();
    const states = new Map<string, RouterState>();
    const feedbackByStep = new WeakMap<object, Map<string, PendingFeedback>>();
    const logger = createHostLogger(createOptionalLogger(ctx, '@kalex/dsh-agents-router'));
    // Cordis-сервисы читаются из исходного контекста, а локальный логгер не является сервисом Cordis.
    const scopedContext: PreflightContext = {
        scopedLogger: logger,
        get fs() {
            return ctx.get('fs');
        },
        get execHosts() {
            return ctx.get('execHosts');
        },
        get tools() {
            return ctx.tools;
        },
        get agents() {
            return ctx.agents;
        },
        get localAlias() {
            return ctx.get('toolExecHosts')?.localAlias;
        },
        get workingDirectory() {
            return ctx.workingDirectory;
        },
        get skills() {
            return ctx.skills;
        }
    };

    const bindings = new Map<RouterAgent, AgentBinding>();
    const failures = new WeakMap<RouterAgent, string>();
    let stopped = false;
    const detach = async (agent: RouterAgent): Promise<void> => {
        const binding = bindings.get(agent);
        bindings.delete(agent);
        if (states.get(agent.id)?.agent === agent) states.delete(agent.id);
        await binding?.dispose?.();
    };
    ctx.effect(
        () => async () => {
            stopped = true;
            await Promise.all(Array.from(bindings.keys(), detach));
        },
        'agents-router: agents'
    );

    const bind = async ({ agent, source, signal }: AgentCreatedEvent, binding: AgentBinding): Promise<void> => {
        const current = () => bindings.get(agent) === binding && !signal?.aborted;
        try {
            signal?.throwIfAborted();
            const headerCwd = agent.session.header.cwd;
            if (typeof headerCwd !== 'string' || headerCwd.length === 0) return;
            let projectRoot: string;
            try {
                projectRoot = await realpath(headerCwd);
                if (!(await stat(projectRoot)).isDirectory()) throw new Error('session project path is not a directory');
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                logger.warn(`agents-router: cannot bind session ${agent.session.id} to its project root: ${message}`);
                return;
            }

            if (!current()) return;
            const state: RouterState = {
                agent,
                sessionId: agent.session.id,
                projectRoot,
                settings: DEFAULT_PROJECT_SETTINGS,
                activePaths: [],
                areaText: '',
                snapshot: undefined,
                rules: [],
                text: '',
                source,
                blockedRoots: new Map(),
                runtimeDiagnostics: new Map(),
                forceEmptyWorkset: false,
                auditRules: new Map(),
                lastLoggedDiagKeys: new Set(),
                invalidateSkills: () => {}
            };
            const { createdAt } = agent.session.header;
            const loaded = source === 'startup' || source === 'clear' ? undefined : await store.loadSession(state.sessionId, projectRoot);
            if (!current()) return;
            // При включении во время agent/created список уже содержит нового агента, но событие могло пройти без Router.
            if (source === 'resume' && loaded?.missing)
                state.restoreWarning = 'session workset was missing; restored as an empty project workset';
            const changedSession = loaded?.state.createdAt !== undefined && loaded.state.createdAt !== createdAt;
            if (!loaded || (createdAt !== undefined && (loaded.missing || changedSession))) {
                try {
                    const reset = await store.resetSession(state.sessionId, projectRoot, createdAt);
                    state.activePaths = reset.state.activePaths;
                } catch (error) {
                    state.activePaths = [];
                    state.forceEmptyWorkset = true;
                    const message = error instanceof Error ? error.message : String(error);
                    state.restoreWarning = `new-session workset reset could not be persisted: ${message}`;
                }
            } else {
                if (loaded.warning) state.restoreWarning = loaded.warning;
                state.activePaths = loaded.state.activePaths;
            }

            if (!current()) return;
            await refreshState(scopedContext, store, state);
            if (!current()) return;
            await recordAudit(state, store, {
                event: source === 'clear' ? 'reset' : `session_init (source="${source}")`,
                workset: state.activePaths.length ? `[${state.activePaths.join(', ')}]` : '[] (empty)',
                diagnostics: [...state.runtimeDiagnostics.values()]
            });
            if (!current()) return;
            // Дочерняя область агента снимается и при отключении Router, не затрагивая другие плагины агента.
            const fiber = agent.ctx.inject(['systemPrompt', 'skills', 'tools'], scope => {
                scope.systemPrompt.context({
                    name: AREA_CONTEXT,
                    order: AREA_CONTEXT_ORDER,
                    text: () => state.areaText,
                    required: true,
                    interpolate: false
                });
                scope.systemPrompt.context({
                    name: RULE_CONTEXT,
                    order: RULE_CONTEXT_ORDER,
                    text: () => state.text,
                    required: true,
                    interpolate: false
                });
                scope.systemPrompt.section({
                    name: USAGE_SECTION,
                    order: USAGE_SECTION_ORDER,
                    interpolate: false,
                    text: 'Project instructions are selected from the session project root and the current router workset. Use built-in file tools for project files; before a terminal or other opaque tool accesses project files, call agents_router_paths(action="add", paths=[...]) first. If a file operation is denied because instructions were refreshed, read the current runtime context and re-plan; do not repeat the same call unchanged.'
                });

                state.invalidateSkills = registerSkillsProvider(
                    scope,
                    ctx,
                    projectRoot,
                    store,
                    items => reportDiagnostics(scopedContext, store, state, items),
                    () => scopes?.scopeParentOf(agent) ?? (ctx.get('agentPresets')?.composedPreset(agent.ctx) ? false : undefined)
                );
                scope.tools.register(makePathTool(scopedContext, store, state, { refreshState, currentDirectory }));

                scope.on(
                    'system-prompt/assemble',
                    async (_assembly, _context, next) => {
                        state.invalidateSkills();
                        await refreshState(scopedContext, store, state);
                        await recordAudit(state, store, {
                            event: 'prompt_assemble',
                            workset: `unchanged (${state.activePaths.length} paths)`,
                            diagnostics: [...state.runtimeDiagnostics.values()]
                        });
                        const result = await next();
                        if (bindings.get(agent) !== binding) return result;
                        const texts = new Map([
                            [AREA_CONTEXT, state.areaText],
                            [RULE_CONTEXT, state.text]
                        ]);
                        const contexts = result.contexts.map(item => {
                            const text = texts.get(item.name);
                            return text === undefined ? item : { ...item, text, interpolate: false };
                        });
                        for (const [contextName, text] of texts) {
                            if (text && !contexts.some(item => item.name === contextName))
                                contexts.push({ name: contextName, text, interpolate: false });
                        }
                        return { ...result, contexts };
                    },
                    { prepend: true }
                );

                scope.on(
                    'agent/pre-step',
                    async (_payload, next) => {
                        state.invalidateSkills();
                        const decision = await next();
                        if (bindings.get(agent) !== binding || decision.kind !== 'enter') return decision;
                        let messages = decision.messages;
                        if (state.snapshot?.areasConfigValid && messages.some(m => m.source?.kind === 'agent-instructions')) {
                            const base = instructionBase(
                                [...agent.session.deriveMessages(), ...messages],
                                currentDirectory(scopedContext, state, agent)
                            );
                            messages = await filterInstructionMessages(messages, projectRoot, state.settings, base);
                        }
                        // Перед запросом RC1 заново читает поставщика контекста, уже с учетом принятого шага.
                        if (state.settings.discoveryMode === 'merge') refreshRuleText(scopedContext, state, messages);
                        return messages === decision.messages ? decision : { ...decision, messages };
                    },
                    { prepend: true }
                );
                // Повтор идёт без нового pre-step, а при max-tokens DSH может отложить сжатие до beforeResend.
                scope.on(
                    'agent/request-finish',
                    async ({ signal: turnSignal }, next) => {
                        const action = await next();
                        const canRefresh = () =>
                            !turnSignal.aborted && bindings.get(agent) === binding && state.settings.discoveryMode === 'merge';
                        if (action?.kind !== 'retry' || !canRefresh()) return action;
                        return {
                            ...action,
                            async beforeResend() {
                                await action.beforeResend?.();
                                if (canRefresh()) refreshRuleText(scopedContext, state);
                            }
                        };
                    },
                    { prepend: true }
                );
            });
            binding.dispose = fiber.dispose;
            await fiber.await();
            if (current()) {
                failures.delete(agent);
                states.set(agent.id, state);
            }
        } catch (error) {
            if (!current()) return;
            await binding.dispose?.();
            delete binding.dispose;
            if (!current()) return;
            const detail = error instanceof Error ? error.message : String(error);
            const message = `plugin initialization failed: ${detail}`;
            failures.set(agent, message);
            logger.error(`agents-router: ${message}`);
        } finally {
            if (bindings.get(agent) === binding && (!binding.dispose || signal?.aborted)) await detach(agent);
        }
    };
    const initializeAgent = async (event: AgentCreatedEvent): Promise<void> => {
        if (stopped) return;
        const existing = bindings.get(event.agent);
        if (existing) return existing.ready;
        const binding: AgentBinding = { ready: Promise.resolve() };
        bindings.set(event.agent, binding);
        binding.ready = bind(event, binding);
        await binding.ready;
    };
    ctx.on('agent/created', initializeAgent);
    ctx.on('agent/disposed', ({ agent }) => detach(agent));

    const targets = new PreflightTargets();
    ctx.on('tools/pre-execute', createPreflightHook(scopedContext, store, states, feedbackByStep, targets));
    ctx.on('tools/execute', targets.dispatch);
    ctx.on('fs/write-intent', targets.intent, { prepend: true });
    ctx.on('fs/edit-intent', targets.intent, { prepend: true });
    ctx.on('fs/delete-intent', targets.intent, { prepend: true });

    ctx.on('tools/post-execute', async (exec, _result, next) => {
        const agentId = exec.agent?.id;
        const state = agentId === undefined ? undefined : states.get(agentId);
        const pending = feedbackByStep.get(exec.toolStep ?? exec.signal);
        const claim = state && pending ? claimPendingFeedback(pending, state.agent.id, exec.callId) : undefined;
        if (!state || !claim) return next();
        if (!claim.shouldDeliver) return next();
        const decision = await next();
        const message = createUserMessage({
            content: [{ type: 'text', text: claim.feedback.reason }],
            source: { kind: name, form: 'notice', summary: 'A project file operation was deferred until current rules were applied.' }
        });
        const notice: RouterMessage = { ...message, id: randomUUID() };
        const suppressed = claim.feedback.group.callCount - 1;
        const batch = createHash('sha256').update(claim.feedback.group.key).digest('hex').slice(0, 12);
        logger.warn(
            `agents-router: replan notice delivered for batch=${batch} calls=${claim.feedback.group.callCount}; suppressed ${suppressed} duplicate notice(s)`
        );
        await recordAudit(state, store, {
            event: `preflight_replan_notice batch=${batch} calls=${claim.feedback.group.callCount} suppressed=${suppressed}`,
            preflight: 'one uniquely identified context returned; file batch remains denied'
        });
        return { ...decision, additionalContexts: [...(decision.additionalContexts ?? []), notice] };
    });

    ctx.on('tools/result', exec => {
        const agentId = exec.agent?.id;
        const state = agentId === undefined ? undefined : states.get(agentId);
        if (state && exec.parent === undefined) state.blockedRoots.delete(exec.callId);
    });

    await Promise.all(ctx.agents.list().map(agent => initializeAgent({ agent, source: 'resume' })));
    const stateForSession = async (sessionId: string) => {
        const agent = ctx.agents.list().find(item => item.session.id === sessionId);
        const failure = agent && failures.get(agent);
        return failure ? { ok: false, status: 503, error: failure } : readRouterState(scopedContext, store, states, sessionId);
    };
    ctx.inject(['connection'], scope => {
        const lifetime = new AbortController();
        scope.effect(() => () => lifetime.abort(), 'agents-router: desktop requests');
        const actions = {
            state: stateForSession,
            reinitialize: async (sessionId: string) => {
                const agent = ctx.agents.list().find(item => item.session.id === sessionId);
                if (!agent) return { ok: false, status: 404, error: 'session is not active in this DSH process' };
                await initializeAgent({ agent, source: 'resume' });
                return stateForSession(sessionId);
            },
            saveSettings: (sessionId: string, settings: Record<string, unknown>) =>
                saveRouterSettings(scopedContext, store, states, sessionId, settings),
            globalSettings: async () => ({ settings: { ...(await store.loadGlobalSettings()).settings } }),
            saveGlobalSettings: (settings: Record<string, unknown>) =>
                store
                    .saveGlobalSettings(settings)
                    .then(result =>
                        result.saved ? { ok: true, settings: result.settings } : { ok: false, status: 400, error: result.errors.join('; ') }
                    ),
            audit: (sessionId: string) => readAuditLog(scopedContext, store, states, sessionId),
            deleteAudit: (sessionId: string) => deleteAuditLog(scopedContext, store, states, sessionId),
            refresh: (sessionId: string) => refreshRouterProject(scopedContext, store, states, sessionId),
            reset: (sessionId: string) => resetRouterWorkset(scopedContext, store, states, sessionId),
            diagnose: (sessionId: string, filePath: string) => diagnoseRouterPath(scopedContext, store, states, sessionId, filePath),
            openFile: async (sessionId: string, filePath: string, signal: AbortSignal) => {
                const agent = ctx.agents.list().find(item => item.session.id === sessionId);
                const state = agent && states.get(agent.id);
                const denied = { ok: false, status: 404, error: 'rule file is not available in this session' };
                if (!state || state.agent !== agent || !state.snapshot?.rules.some(rule => rule.filePath === filePath)) return denied;
                const target = await realpath(filePath).catch(() => undefined);
                if (!target || !inside(state.projectRoot, target) || !(await stat(target).catch(() => undefined))?.isFile()) return denied;
                signal.throwIfAborted();
                // Ссылка могла сменить цель даже внутри проекта после обнаружения правила.
                if (
                    states.get(agent.id) !== state ||
                    !state.snapshot?.rules.some(rule => rule.filePath === filePath && rule.canonicalPath === target)
                )
                    return denied;
                const desktop = ctx.get('desktopFiles');
                if (!desktop?.canOpen()) return { ok: false, status: 503, error: 'workspace file opening is unavailable' };
                await desktop.open({ path: target, action: 'reveal' }, signal);
                return { ok: true };
            },
            workset: (sessionId: string, action: string, filePath: string) =>
                updateRouterWorkset(scopedContext, store, states, sessionId, action, filePath)
        };
        const routes = routerRoutes(actions, lifetime.signal, route => logger.error(`agents-router: ${route} failed`));
        for (const route of routes) scope.connection.fetch.register(route);
    });
}
