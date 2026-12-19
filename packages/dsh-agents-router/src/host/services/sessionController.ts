import path from 'node:path';
import { RULE_CONTEXT } from '../../shared/constants/index.ts';
import type {
    DiscoveredRule,
    ProjectDiscoverySnapshot,
    ProjectSettings,
    RouterDiagnostic,
    RouterDiagnosticExtended
} from '../../shared/models/RouterModels.ts';
import type { RouterStore } from './store.ts';

export interface RouterSession {
    readonly id: string;
    readonly header: { readonly cwd?: string; readonly createdAt?: number };
    deriveMessages(): RouterMessage[];
}

export interface RouterAgent {
    readonly id: string;
    readonly status: string;
    readonly session: RouterSession;
    readonly inbox: { readonly nextTurn: readonly object[]; readonly nextStep: readonly object[] };
    runMaintenance<T>(action: (signal: { throwIfAborted(): void }) => Promise<T>): Promise<T>;
}

export interface RouterMessage {
    id?: string;
    role?: string;
    content?: { type: string; text?: string }[];
    source?: InstructionMessage['source'] & {
        kind: string;
        name?: string;
        form?: string;
        summary?: string;
        sections?: { name: string; text?: string }[];
    };
}

export interface RouterState {
    readonly agent: RouterAgent;
    readonly sessionId: string;
    readonly projectRoot: string;
    settings: ProjectSettings;
    activePaths: string[];
    areaText: string;
    snapshot: ProjectDiscoverySnapshot | undefined;
    validatedIsolationRoot?: string | undefined;
    rules: ReturnType<typeof selectRules>;
    nativeVersions?: ReadonlyMap<string, string>;
    text: string;
    readonly source: string;
    readonly blockedRoots: Map<string, string>;
    runtimeDiagnostics: Map<string, RouterDiagnostic>;
    forceEmptyWorkset: boolean;
    auditRules?: Map<string, ReturnType<typeof selectRules>[number]>;
    lastLoggedBatchKey?: string;
    lastLoggedDiagKeys?: Set<string>;
    invalidateSkills: () => void;
    restoreWarning?: string | undefined;
    auditWarning?: string;
}

export interface RouterHostContext {
    readonly localAlias?: string | undefined;
    readonly scopedLogger?: { warn(message: string): void; error(message: string): void };
    readonly agents: { list(): RouterAgent[] };
    readonly workingDirectory: { get(session: RouterSession): string | undefined; host?(session: RouterSession): object | undefined };
    readonly skills: { list(options: { readonly cwd: string; readonly scope?: RouterAgent }): Promise<RouterSkill[]> };
}

export interface RouterSkill {
    readonly name: string;
    readonly description: string;
    readonly path?: string;
    readonly provider?: string;
    readonly invocation?: { readonly modelInvocable?: boolean; readonly userInvocable?: boolean };
}

import { discoverProject } from './discovery.ts';
import { diagnostic } from './discoveryFs.ts';
import { type InstructionMessage, instructionKey, nativeRuleVersions, readGuidance } from './instructionRedirection.ts';
import { computeContextMetrics } from './metrics.ts';
import { renderAreas, renderRules, ruleRevision, selectRules } from './ruleSelector.ts';

export async function reportDiagnostics(
    _ctx: RouterHostContext,
    store: RouterStore,
    state: RouterState,
    items: RouterDiagnostic[]
): Promise<RouterDiagnostic[]> {
    for (const item of items) state.runtimeDiagnostics.set(item.key, item);
    if (!items.length) return [];
    try {
        const fresh = await store.markDiagnostics(state.sessionId, state.projectRoot, items);
        for (const item of fresh) _ctx.scopedLogger?.warn(diagnosticWarning(item));
        return fresh;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        _ctx.scopedLogger?.error(`agents-router: could not persist diagnostics for ${state.sessionId}: ${message}`);
        return items;
    }
}

export async function refreshState(ctx: RouterHostContext, store: RouterStore, state: RouterState): Promise<RouterState> {
    const project = await store.loadProjectSettings(state.projectRoot);
    const session = await store.loadSession(state.sessionId, state.projectRoot);
    state.settings = project.settings;
    state.activePaths = state.forceEmptyWorkset ? [] : session.state.activePaths;
    const previous = state.validatedIsolationRoot ?? (state.forceEmptyWorkset ? undefined : session.state.validatedIsolationRoot);
    const snapshot = await discoverProject(state.projectRoot, project.settings, previous);
    state.snapshot = snapshot;
    state.validatedIsolationRoot = snapshot.validatedIsolationRoot;
    if (session.state.validatedIsolationRoot !== snapshot.validatedIsolationRoot) {
        try {
            await store.updateSession(state.sessionId, state.projectRoot, current => ({
                ...current,
                validatedIsolationRoot: snapshot.validatedIsolationRoot
            }));
        } catch (error) {
            state.restoreWarning = `could not persist session isolation: ${error instanceof Error ? error.message : String(error)}`;
        }
    }
    state.runtimeDiagnostics = new Map();
    state.areaText = [renderAreas(state.snapshot), state.validatedIsolationRoot && readGuidance(project.settings)]
        .filter(Boolean)
        .join('\n\n');
    state.rules = selectRules(state.snapshot, state.activePaths);
    refreshRuleText(ctx, state);
    const warnings = [project.warning, session.warning, state.restoreWarning]
        .filter((message): message is string => typeof message === 'string')
        .map(message => diagnostic('restore-warning', state.projectRoot, message));
    if (
        (project.settings.redirectRootInstructionFiles || project.settings.redirectInstructionDirectories) &&
        !state.validatedIsolationRoot &&
        !state.snapshot.diagnostics.some(item => item.code === 'instructions-root-unavailable')
    ) {
        const configPath = `${project.settings.instructionsRoot}/dsh/agents-router.json`;
        warnings.push({
            code: 'instruction-redirection-config',
            target: configPath,
            message: 'Instruction redirection is disabled until agents-router.json exists and is valid; original reads are unchanged.',
            key: `instruction-redirection-config:${state.projectRoot}:${configPath}`
        });
    }
    await reportDiagnostics(ctx, store, state, [...state.snapshot.diagnostics, ...warnings]);
    return state;
}

export function renderInstructionRoots(state: RouterState): string {
    const root =
        state.snapshot?.resolvedInstructionsRoot ??
        (state.settings.resolverMode === 'absolute'
            ? state.settings.instructionsRoot
            : path.resolve(state.projectRoot, state.settings.instructionsRoot));
    return [
        `@workspace/ and unprefixed relative paths refer to the workspace: ${state.projectRoot}`,
        `@instructions/ refers to the instruction directory: ${root}`,
        'These prefixes describe how to interpret paths, not file tool syntax or access permissions. Invoke skills by name.'
    ].join('\n');
}

export function nativeHasRule(versions: ReadonlyMap<string, string> | undefined, rule: DiscoveredRule): boolean {
    if (!rule.hash || !versions?.size) return false;
    return (
        versions.get(instructionKey(rule.filePath)) === rule.hash ||
        Boolean(rule.canonicalPath && versions.get(instructionKey(rule.canonicalPath)) === rule.hash)
    );
}

export function refreshRuleText(ctx: RouterHostContext, state: RouterState, pending: readonly InstructionMessage[] = []): void {
    const versions =
        state.settings.discoveryMode === 'merge' && !ctx.workingDirectory.host?.(state.agent.session)
            ? nativeRuleVersions(
                  state.projectRoot,
                  [...state.agent.session.deriveMessages(), ...pending],
                  currentDirectory(ctx, state, state.agent),
                  ctx.localAlias
              )
            : new Map<string, string>();
    if (!pending.length) state.nativeVersions = versions;
    const missing = state.rules.filter(rule => !nativeHasRule(versions, rule));
    state.text = renderRules(missing);
    if (state.snapshot && !state.snapshot.rulesComplete)
        state.text = [
            state.text,
            'Router warning: project rule discovery is incomplete; do not perform project file operations until access is restored.'
        ]
            .filter(Boolean)
            .join('\n\n');
}

export function findLiveState(
    ctx: RouterHostContext,
    states: ReadonlyMap<string, RouterState>,
    sessionId: string
): { readonly agent: RouterAgent; readonly state: RouterState } | undefined {
    const agent = ctx.agents.list().find(item => item.session.id === sessionId);
    const state = agent ? states.get(agent.id) : undefined;
    return agent && state ? { agent, state } : undefined;
}

export function currentDirectory(ctx: RouterHostContext, state: RouterState, agent: RouterAgent): string {
    try {
        const value = ctx.workingDirectory.get(agent.session);
        if (typeof value === 'string' && path.isAbsolute(value)) return value;
    } catch {
        /* The immutable Session header remains the fallback. */
    }
    return state.projectRoot;
}

export function isTrulyIdle(agent: RouterAgent): boolean {
    return agent.status === 'idle' && agent.inbox.nextTurn.length === 0 && agent.inbox.nextStep.length === 0;
}

export function historyHasRule(session: RouterSession, rule: DiscoveredRule): boolean {
    const snapshot = session.deriveMessages().findLast(message => message.role === 'user' && message.source?.kind === 'runtime-context');
    const source = snapshot?.source;
    if (source?.form !== 'snapshot' || !Array.isArray(source.sections) || !rule.hash || typeof rule.content !== 'string') return false;
    const text = source.sections.find(section => section?.name === RULE_CONTEXT)?.text;
    if (typeof text !== 'string') return false;
    const revision = `\n${ruleRevision(rule)}Applies to: `;
    const start = text.indexOf(revision);
    if (start < 0) return false;
    const body = text.indexOf('\n\n', start + revision.length);
    return body >= 0 && text.startsWith(rule.content.trim(), body + 2);
}

interface PreflightCall {
    readonly callId: string;
    readonly name: string;
    readonly paths?: readonly string[];
}

interface ToolExecution {
    readonly callId: string;
    readonly rootCallId?: string;
    readonly parent?: object;
}

export interface FeedbackGroup {
    readonly key: string;
    readonly callCount: number;
    claimed: boolean;
}

export interface PendingFeedback {
    readonly reason: string;
    readonly group: FeedbackGroup;
}

interface FeedbackClaim {
    readonly feedback: PendingFeedback;
    readonly shouldDeliver: boolean;
}

export function claimPendingFeedback(
    pendingFeedback: Map<string, PendingFeedback>,
    agentId: string,
    callId: string
): FeedbackClaim | undefined {
    const key = feedbackKey(agentId, callId);
    const feedback = pendingFeedback.get(key);
    if (!feedback) return undefined;
    pendingFeedback.delete(key);
    if (feedback.group.claimed) return { feedback, shouldDeliver: false };
    feedback.group.claimed = true;
    return { feedback, shouldDeliver: true };
}

export function denyCalls(
    calls: readonly PreflightCall[],
    exec: ToolExecution,
    pendingFeedback: Map<string, PendingFeedback>,
    state: RouterState,
    reason: string
): {
    readonly kind: 'deny';
    readonly reason: string;
    readonly info: { readonly name: string; readonly code: string; readonly reason: string };
} {
    const callIds = [...new Set(calls.map(call => call.callId))];
    const groupKey = exec.parent !== undefined ? (exec.rootCallId ?? exec.callId) : callIds.toSorted().join('|');
    const group: FeedbackGroup = { key: groupKey, callCount: callIds.length, claimed: false };
    for (const call of calls) pendingFeedback.set(feedbackKey(state.agent.id, call.callId), { reason, group });
    if (exec.parent !== undefined) state.blockedRoots.set(exec.rootCallId ?? exec.callId, reason);
    return preflightDenial(reason);
}

export function preflightDenial(reason: string) {
    return { kind: 'deny' as const, reason, info: { name: 'AgentsRouterPreflightError', code: 'AGENTS_ROUTER_REPLAN_REQUIRED', reason } };
}

export function feedbackKey(agentId: string, callId: string): string {
    return `${agentId}:${callId}`;
}

export function preflightEvent(
    kind: string,
    tool: string,
    resolvedPaths: readonly string[] | ReadonlySet<string>,
    calls: readonly PreflightCall[]
): string {
    const resolved = [...resolvedPaths];
    if (kind === 'file_preflight') {
        const count = resolved.length;
        return `${kind} tool="${tool}" (${count ? `+${count} paths` : 'cached workset'})`;
    }
    const paths = resolved.length ? resolved : calls.flatMap(call => call.paths ?? []);
    return `${kind} tool="${tool}" (${paths.join(', ')})`;
}

export async function readRouterState(
    ctx: RouterHostContext,
    store: RouterStore,
    states: ReadonlyMap<string, RouterState>,
    sessionId: string
) {
    const found = findLiveState(ctx, states, sessionId);
    if (!found) return { ok: false, status: 404, error: 'session is not active in this DSH process' };
    const { agent, state } = found;
    await refreshState(ctx, store, state);
    const snapshot = state.snapshot;
    if (!snapshot) throw new Error('project discovery is unavailable after refresh');
    state.invalidateSkills();
    const availableSkills = (await ctx.skills.list({ cwd: state.projectRoot, scope: agent })).filter(
        skill =>
            skill.provider === 'agents-router-project' &&
            (skill.invocation?.userInvocable !== false || skill.invocation?.modelInvocable !== false)
    );
    const modelSkills = availableSkills.filter(skill => skill.invocation?.modelInvocable !== false);
    const selected = new Map(state.rules.map(rule => [rule.id ?? rule.sourcePath, rule]));
    const rules = snapshot.rules.map(rule => {
        const current = selected.get(rule.id ?? rule.sourcePath);
        return {
            source: rule.sourcePath,
            sourcePath: rule.sourcePath,
            filePath: rule.filePath,
            area: rule.area,
            description: rule.description,
            enabled: rule.enabled,
            selected: Boolean(current),
            appliesTo: current?.appliesTo ?? [],
            characters: rule.content?.length ?? 0,
            reason: current
                ? current.appliesTo.includes('always')
                    ? 'always'
                    : 'matches active workset'
                : !rule.enabled
                  ? 'disabled'
                  : !state.activePaths.length
                    ? 'requires a matching project path'
                    : 'path or area filters did not match'
        };
    });
    const messages = agent.session.deriveMessages();
    const metrics = computeContextMetrics(
        {
            text: state.text,
            areaText: state.areaText,
            rules: state.rules.map(rule => ({ id: rule.id ?? rule.sourcePath })),
            snapshot: {
                areas: new Map(
                    [...snapshot.areas].map(([name, area]) => [
                        name,
                        { enabled: Boolean(area.enabled), available: Boolean(area.available) }
                    ])
                )
            },
            settings: { tokenBudget: state.settings.tokenBudget }
        },
        availableSkills,
        modelSkills,
        messages
    );
    return {
        ok: true,
        sessionId,
        status: agent.status,
        canReset: isTrulyIdle(agent),
        projectRoot: state.projectRoot,
        workspaceRoot: state.projectRoot,
        resolverMode: state.settings.resolverMode,
        instructionsRoot: state.settings.instructionsRoot,
        resolvedInstructionsRoot: snapshot.resolvedInstructionsRoot,
        areasConfigPath: path.posix.join(
            snapshot.instructionsRoot
                ? path.relative(state.projectRoot, snapshot.instructionsRoot).split(path.sep).join('/')
                : state.settings.instructionsRoot,
            'dsh',
            'agents-router.json'
        ),
        settings: state.settings,
        activePaths: state.activePaths,
        rules,
        areas: [...snapshot.areas].map(([name, area]) => ({
            name,
            path: area.path,
            keywords: area.keywords,
            enabled: area.enabled,
            available: area.available,
            parent: area.parent,
            reason: !area.enabled
                ? 'disabled'
                : !area.available
                  ? area.parent
                      ? 'parent or area folder unavailable'
                      : 'area folder unavailable'
                  : 'available'
        })),
        skills: availableSkills.map(({ name, description, path: sourcePath, invocation }) => ({
            name,
            description,
            sourcePath,
            invocation
        })),
        diagnostics: [...state.runtimeDiagnostics.values()].map(item => diagnosticResponse(state.projectRoot, item)),
        auditWarning: state.auditWarning,
        globalSettings: (await store.loadGlobalSettings()).settings,
        metrics,
        coverage: [
            { tool: 'read', pathField: 'file_path', coverage: 'single path; all assistant file calls preflighted before execution' },
            { tool: 'read_image', pathField: 'file_path', coverage: 'single path; all assistant file calls preflighted before execution' },
            { tool: 'write', pathField: 'file_path', coverage: 'single target path; new files supported' },
            { tool: 'edit', pathField: 'file_path', coverage: 'single target path' },
            {
                tool: 'apply_patch',
                pathField: 'input',
                coverage: 'add, update, delete and both move paths; whole assistant batch or one nested patch'
            },
            { tool: 'str_replace_editor', pathField: 'path', coverage: 'single path; supported command required' },
            { tool: 'glob / grep', pathField: 'none', coverage: 'search only; results do not enter workset' },
            {
                tool: 'terminal / scripts / other tools',
                pathField: 'agents_router_paths(paths)',
                coverage: 'opaque accesses are not guaranteed; declared paths are advisory inputs'
            }
        ]
    };
}

function diagnosticResponse(root: string, { target, ...details }: RouterDiagnostic): RouterDiagnosticExtended {
    const response = { ...details, path: path.resolve(root, target) };
    if (details.code === 'instructions-root-unavailable') return { ...response, target, level: 'error' };
    if (details.code === 'instruction-file-missing') return { ...response, target, level: 'warning' };
    return details.code === 'restore-warning' || details.code === 'instruction-redirection-config' ? response : { ...response, target };
}

function diagnosticWarning({ code, target, message }: RouterDiagnostic): string {
    const relative = target.split('/').every(part => part.length > 0 && part !== '..' && !/[\\:\r\n]/.test(part));
    // Ошибки файловой системы могут повторять абсолютный путь в тексте. Полный текст остаётся в API.
    const reason = /[\\/\r\n]/.test(message) ? message.match(/\bE[A-Z0-9]+\b/)?.[0] : message;
    if (relative) return `agents-router: ${target}: ${reason || code}`;
    return reason ? `agents-router: ${code}: ${reason}` : `agents-router: ${code}`;
}
