import { describe, expect, test } from 'vitest';
import { GitHub } from './github-release.ts';
import { recoveryEvent } from './release-recovery.ts';

const repository = 'example/repo';
const actor = 'release-owner';
const event = { ref: 'refs/heads/main', repository: { full_name: repository, default_branch: 'main' }, sender: { login: actor } };
const before = 'a'.repeat(40);
const after = 'b'.repeat(40);
const reason = 'Сверено с журналом: PR #8, поле "labels" при слиянии';
const review = { number: 8, before, after, labels: ['release:minor', 'docs'], reason };
const dispatch = (recovery: string) => ({ ...event, inputs: { recovery } });
const manual = dispatch(JSON.stringify(review));

function fixture(...responses: Response[]) {
    const calls: string[] = [];
    const api = new GitHub(repository, 'fixture', async (url, options) => {
        calls.push(`${options?.method} ${url}`);
        return responses.shift() ?? Response.json({ permission: 'admin', user: { login: actor } });
    });
    return { api, calls };
}

describe('Продолжение очереди и ручная сверка через workflow_dispatch', () => {
    test('без сверки не требует администратора, в том числе при повторе другим участником', async () => {
        const { api, calls } = fixture();
        for (const payload of [event, { ...event, inputs: {} }, { ...event, inputs: null }, dispatch('')]) {
            await expect(recoveryEvent(api, payload, actor, 'other')).resolves.toBeUndefined();
        }
        expect(calls).toEqual([]);
    });

    test('проверяет только полномочия, не запрашивая текущие метки вместо исходных', async () => {
        for (const labels of [review.labels, ['release:skip'], [], ['release:major', 'good first issue']]) {
            const { api, calls } = fixture();
            const recovery = JSON.stringify({ ...review, labels });
            await expect(recoveryEvent(api, dispatch(recovery), actor, actor)).resolves.toStrictEqual({
                repository,
                number: 8,
                before,
                after,
                labels: labels.map(name => ({ name })),
                review: { actor, reason }
            });
            expect(calls).toEqual([`GET https://api.github.com/repos/${repository}/collaborators/${actor}/permission`]);
        }
    });

    test('не доверяет другой ветке, репозиторию, автору и чужому перезапуску сверки', async () => {
        const { api, calls } = fixture();
        for (const payload of [
            null,
            {},
            { ...event, ref: 'refs/tags/main' },
            { ...event, repository: { ...event.repository, full_name: 'fork/repo' } },
            { ...event, repository: { ...event.repository, default_branch: 'other' } },
            { ...event, sender: { login: 'other' } }
        ]) {
            await expect(recoveryEvent(api, payload, actor, actor)).rejects.toThrow();
        }
        await expect(recoveryEvent(api, manual, actor, 'other')).rejects.toThrow();
        for (const login of ['', '../other', 'admin?x=', 'owner\n::error::']) {
            await expect(recoveryEvent(api, { ...manual, sender: { login } }, login, login)).rejects.toThrow();
        }
        expect(calls).toEqual([]);
    });

    test('не считает неверные входы обычным продолжением и не выводит испорченный JSON', async () => {
        const { api, calls } = fixture();
        for (const inputs of [[], '', { recovery: null }, { recovery: 8 }, { recovery: '', actor }, { labels: [] }]) {
            await expect(recoveryEvent(api, { ...event, inputs }, actor, actor)).rejects.toThrow();
        }
        const raw = JSON.stringify(review);
        for (const value of [
            ' ',
            'null',
            '[]',
            `${raw}\n`,
            raw.replace('{', '{"labels":[],'),
            raw.replace(':8,', ':8.0000000000000001,')
        ]) {
            await expect(recoveryEvent(api, dispatch(value), actor, actor)).rejects.toThrow(/recovery/);
        }
        await expect(recoveryEvent(api, dispatch('::warning::bad'), actor, actor)).rejects.toThrow(/^Некорректный JSON в recovery$/);
        expect(calls).toEqual([]);
    });

    test('отклоняет подмену полей, неполные границы, конфликт меток и команды GitHub Actions', async () => {
        const { api, calls } = fixture();
        for (const override of [
            { actor },
            { version: '1.2.0' },
            { number: '8' },
            { number: 0 },
            { number: 1.2 },
            { number: 2 ** 53 },
            { before: after },
            { before: [before] },
            { before: '0'.repeat(40) },
            { after: 'abcd' },
            { after: `${after}\n` },
            { labels: undefined },
            { labels: 'docs' },
            { labels: [{ name: 'docs' }] },
            { labels: [''] },
            { labels: ['docs', 'docs'] },
            { labels: ['release:minor', 'release:skip'] },
            { labels: ['release:major', 'release:minor'] },
            { labels: ['release:skip '] },
            { labels: ['docs\nfoo=bar'] },
            { labels: ['::warning::'] },
            { reason: 8 },
            { reason: '   ' },
            { reason: 'ok\rfoo=bar' },
            { reason: 'ok\u2028foo' },
            { reason: 'ok\u001b[31m' },
            { reason: '::add-mask::text' },
            { reason: '##[warning]text' }
        ]) {
            const payload = dispatch(JSON.stringify({ ...review, ...override }));
            await expect(recoveryEvent(api, payload, actor, actor)).rejects.toThrow();
        }
        expect(calls).toEqual([]);
    });

    test('при каждом повторе требует действующие права admin именно этого пользователя', async () => {
        const { api, calls } = fixture(
            Response.json({ permission: 'admin' }),
            Response.json({ permission: 'write', role_name: 'admin' }),
            Response.json({ permission: 'admin', user: { login: 'other' } }),
            Response.json({}),
            new Response(null, { status: 403 })
        );
        await expect(recoveryEvent(api, manual, actor, actor)).resolves.toMatchObject({ review: { actor, reason } });
        for (let attempt = 0; attempt < 4; attempt++) await expect(recoveryEvent(api, manual, actor, actor)).rejects.toThrow();
        expect(calls).toHaveLength(5);
    });
});
