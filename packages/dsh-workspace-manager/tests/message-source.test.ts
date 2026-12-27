import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import type { MessageSourceMap, UserMessage } from '@deepseek-ai/dsh-llm/types';
import { assert, expect, expectTypeOf, onTestFinished, test, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { isWorkspaceDirectoriesMessage } from '../src/host/context/workspaceDirectoriesContext.ts';
import { type LinkedDirectory, WorkspaceDirectoriesProvider } from '../src/index.ts';

test('accepts the registered workspace source but rejects an undeclared kind in the same SDK', () => {
    type Source = Parameters<typeof createUserMessage>[0]['source'];
    const source = { kind: 'workspace-directories', form: 'instructions' } as const;
    const message = createUserMessage({ content: [{ type: 'text', text: 'Directories' }], source });
    expectTypeOf(source).toExtend<MessageSourceMap['workspace-directories']>();
    expectTypeOf<MessageSourceMap['model-selection']>().toExtend<Source>();
    expectTypeOf({ ...source, kind: 'undeclared-workspace-source' } as const).not.toExtend<Source>();
    expect(isWorkspaceDirectoriesMessage(message)).toBe(true);
    expect(message.source).toEqual(source);
});

test('preserves a previously injected context without duplicating it in the same turn', async () => {
    const cwd = testTempDir();
    const directories: LinkedDirectory[] = [
        { path: cwd, source: 'primary', alias: 'primary', readOnly: false, addedAt: 1 },
        { path: join(cwd, 'docs'), source: 'config', alias: 'docs', readOnly: true, addedAt: 2 }
    ];
    const ctx = new Context();
    onTestFinished(() => ctx.fiber.dispose());
    const list = vi.spyOn(WorkspaceDirectoriesProvider.prototype, 'list').mockReturnValue(directories);
    onTestFinished(() => list.mockRestore());
    await ctx.plugin(WorkspaceDirectoriesProvider, { enableTools: false, enableContextInjection: true }).await();
    const agent = { id: 'context', session: { id: 'context', header: { cwd } } } as Agent;
    const signal = new AbortController().signal;
    const modelSelection = { provider: 'test', model: 'test' };
    const step = (number: number, messages: UserMessage[]) =>
        ctx.waterfall(
            'agent/pre-step',
            { agent, turn: 1, step: number, messages, signal, modelSelection },
            async () => ({ kind: 'enter', messages, startsRequestSeries: true })
        );
    const user = createUserMessage({ content: [{ type: 'text', text: 'Hello' }], source: { kind: 'user' } });
    const first = await step(1, [user]);
    assert.ok(first.kind === 'enter');
    expect(first.messages).toMatchObject([{ source: { kind: 'workspace-directories', form: 'instructions' } }, user]);
    list.mockReturnValue(directories.toReversed().map(directory => ({ ...directory, addedAt: 3 })));
    const second = await step(2, first.messages);
    assert.ok(second.kind === 'enter');
    expect(second.messages).toBe(first.messages);
    expect(second.messages.filter(isWorkspaceDirectoriesMessage)).toHaveLength(1);
});
