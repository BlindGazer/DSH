import { describe, expect, test, vi } from 'vitest';
import { fixture } from './preview-fixture.ts';
import { putPreview } from './preview-state.ts';
import { retireLegacy } from './release-tags.ts';

const head = 'a'.repeat(40);
const tag = 'dsh-0.4.0';
const files = new Map(
    ['agents-router', 'core', 'logger', 'logger-core', 'openai-hub', 'proxy-provider', 'workspace-manager'].map(name => [
        `dsh-${name}.tgz`,
        Buffer.from(name)
    ])
);

function transition(get?: (path: string) => object | undefined) {
    const { state, api } = fixture(get, 'BlindGazer/DSH');
    const old = state.seed('pr-10', 10, 'b'.repeat(40));
    const guard = vi.fn(async () => {});
    const publish = () => putPreview(api, 10, head, '1.1.3-dsh-0.4.0', 'Notes', files, guard, tag);
    const replace = async () => retireLegacy(api, 10, await publish());
    return { state, api, old, guard, publish, replace };
}

describe('Переход с pr-10 на dsh-0.4.0', () => {
    test('все семь файлов скачаны и сверены до удаления прежнего выпуска, затем удаляется только его тег', async () => {
        const { state, old, replace } = transition();
        state.seed('pr-100', 100, head);
        state.seed('other-v1.2.3', 10, head);
        using links = vi.spyOn(console, 'log').mockImplementation(() => {});
        await replace();
        expect(links).toHaveBeenCalledWith('https://github.com/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-openai-hub.tgz');
        expect(links).toHaveBeenCalledWith(expect.stringContaining('проверено по публичным ссылкам: 7'));
        expect(links).toHaveBeenCalledWith(expect.stringContaining('Удалён предварительный выпуск `pr-10`'));
        expect(links).toHaveBeenCalledWith('Удалён тег `pr-10`.');
        const deleteOld = `DELETE releases/${old.release.id}`;
        const before = state.requests.slice(0, state.requests.indexOf(deleteOld));
        expect(before.filter(request => request.startsWith('GET /BlindGazer/DSH/releases/download/dsh-0.4.0/'))).toHaveLength(7);
        const release = state.releases.find(r => r.tag_name === tag);
        expect(release?.assets.map(asset => asset.name)).toEqual([...files.keys()]);
        expect(release?.assets.map(asset => `GET releases/assets/${asset.id}`)).toEqual(
            before.filter(request => request.startsWith('GET releases/assets/'))
        );
        expect(state.writes.filter(request => request.startsWith('DELETE'))).toEqual([deleteOld, 'DELETE git/refs/tags/pr-10']);
        expect([...state.refs.keys()]).toEqual(['pr-100', 'other-v1.2.3', tag]);
        expect(state.releases.map(row => row.tag_name)).toEqual(['pr-100', 'other-v1.2.3', tag]);
        state.writes = [];
        await replace();
        expect(state.writes).toEqual([]);
    });
    test.each(['недоступна', 'устарела'])('при исправном API публичная ссылка %s: прежний адрес остаётся', async reason => {
        const { state, replace, old } = transition();
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const path = '/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-openai-hub.tgz';
        if (reason === 'недоступна') state.fail = `GET ${path}`;
        else state.staleLink = path;
        await expect(replace()).rejects.toThrow(/dsh-openai-hub/);
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('опубликован'));
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Удалён'));
        expect(state.requests).toContain(`GET ${path}`);
        expect(state.releases).toContain(old.release);
        expect(state.target('pr-10')).toBe('b'.repeat(40));
    });
    test.each(['сбой передачи', 'ошибка скачивания', 'повреждённые байты'])('старый адрес сохраняется: %s', async reason => {
        let downloads = 0;
        const { state, replace, old } = transition(path => {
            if (path.startsWith('releases/assets/') && ++downloads === 7) {
                if (reason === 'ошибка скачивания') throw new Error('HTTP 503');
                if (reason === 'повреждённые байты') state.files.set(Number(path.split('/')[2]), Buffer.from('подмена'));
            }
            return undefined;
        });
        if (reason === 'сбой передачи') state.corrupt = true;
        await expect(replace()).rejects.toThrow();
        expect(state.releases).toContain(old.release);
        expect(state.target('pr-10')).toBe('b'.repeat(40));
        expect(state.writes.some(request => request.startsWith('DELETE'))).toBe(false);
    });
    test.each(['запоздалый запуск', 'исчез файл', 'новый тег заменён', 'чужой старый тег', 'посторонний черновик'])(
        'перед удалением повторно проверяет PR и принадлежность обоих выпусков: %s',
        async reason => {
            const { state, publish, api, old, guard } = transition();
            const confirm = await publish();
            state.writes = [];
            if (reason === 'запоздалый запуск') guard.mockRejectedValue(new Error('новая попытка'));
            if (reason === 'исчез файл') state.releases.find(row => row.tag_name === tag)?.assets.pop();
            if (reason === 'новый тег заменён') state.seed(tag, 11, head);
            if (reason === 'чужой старый тег') old.annotation.message = 'DSH preview PR #100';
            if (reason === 'посторонний черновик') state.releases.push({ ...old.release, id: 99, draft: true });
            await expect(retireLegacy(api, 10, confirm)).rejects.toThrow();
            expect(state.writes).toEqual([]);
        }
    );
    test('после ошибки удаления тега повторно проверяет адрес и удаляет только оставшийся тег', async () => {
        const { state, replace } = transition();
        state.fail = 'DELETE git/refs/tags/pr-10';
        await expect(replace()).rejects.toThrow(/503/);
        expect(state.releases.map(row => row.tag_name)).toEqual([tag]);
        expect(state.refs.has('pr-10')).toBe(true);
        state.fail = '';
        state.writes = [];
        await replace();
        expect(state.writes).toEqual(['DELETE git/refs/tags/pr-10']);
    });
});
