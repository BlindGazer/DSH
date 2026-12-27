import type { DirectoryRegistry } from '../../src/host/services/WorkspaceLinks.ts';

const owner = (id: string) => ({ id, title: 'Shared', defaultEnvironmentId: `env:${id}` });

export function testRegistry(main: string, ...extra: string[]) {
    const directories = new Map([['one', [main, ...extra]]]);
    const sessions = new Map([['current', 'one'], ['session', 'one'], ['other', 'one']]);
    const registry: DirectoryRegistry = {
        get: id => directories.has(id) ? owner(id) : undefined,
        list: () => Array.from(directories.keys(), owner),
        resolveBySession(id) {
            const workspace = sessions.get(id);
            return workspace ? this.get(workspace) : undefined;
        },
        async findByMainDirectory(root) {
            return this.list().filter(item => directories.get(item.id)?.[0] === root);
        },
        environments: {
            get(id) {
                const folders = directories.get(id.slice(4));
                return folders && { updatedAt: '2026-12-01', resources: folders.map(path => ({ kind: 'dir', path })) };
            },
            mainDirectory(id) {
                const root = this.get(id)?.resources[0]?.path;
                if (!root) throw new Error('Missing environment');
                return root;
            }
        }
    };
    return { registry, directories, sessions };
}
