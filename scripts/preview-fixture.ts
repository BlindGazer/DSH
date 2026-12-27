import { createHash } from 'node:crypto';
import { expect } from 'vitest';
import { GitHub, type Release } from './github-release.ts';

interface Ref {
    sha: string;
    type: string;
}

interface Tag {
    sha: string;
    tag: string;
    message: string;
    object: Ref;
}

export function fixture(get?: (path: string) => object | undefined, repository = 'example/repo') {
    const refs = new Map<string, Ref>();
    const tags = new Map<string, Tag>();
    let id = 0;
    function annotate(tag: string, message: string, head: string) {
        const sha = (++id).toString(16).padStart(40, '0');
        const annotation = { sha, tag, message, object: { type: 'commit', sha: head } };
        tags.set(sha, annotation);
        return annotation;
    }
    const state = {
        refs,
        tags,
        releases: [] as Release[],
        files: new Map<number, Buffer>(),
        requests: [] as string[],
        writes: [] as string[],
        fail: '',
        staleLink: '',
        corrupt: false,
        target: (tag: string) => tags.get(refs.get(tag)?.sha ?? '')?.object.sha,
        seed(tag: string, number: number, head: string) {
            const message = `DSH preview PR #${number}`;
            const annotation = annotate(tag, message, head);
            refs.set(tag, { type: 'tag', sha: annotation.sha });
            const release: Release = {
                id: ++id,
                name: tag,
                tag_name: tag,
                body: `<!-- ${message} -->\n\nNotes`,
                target_commitish: head,
                draft: false,
                prerelease: true,
                assets: []
            };
            state.releases.push(release);
            return { release, annotation };
        }
    };
    const api = new GitHub(repository, 'fixture', async (url, init) => {
        const { hostname, pathname, searchParams } = new URL(String(url));
        const path = pathname.replace(`/repos/${repository}/`, '');
        const method = init?.method ?? 'GET';
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const request = `${method} ${path}`;
        state.requests.push(request);
        if (method !== 'GET') state.writes.push(request);
        if (state.fail === request) return new Response(null, { status: 503 });
        if (hostname === 'github.com') {
            expect(new Headers(init?.headers).has('authorization')).toBe(false);
            if (pathname === state.staleLink) return new Response('old');
            const release = state.releases.find(
                row => !row.draft && pathname.startsWith(`/${repository}/releases/download/${row.tag_name}/`)
            );
            const asset = release?.assets.find(item => pathname.endsWith(`/${item.name}`));
            if (!asset) return new Response(null, { status: 404 });
            return Response.redirect(`https://release-assets.githubusercontent.com/${asset.id}`, 302);
        }
        if (hostname === 'release-assets.githubusercontent.com') {
            expect(new Headers(init?.headers).has('authorization')).toBe(false);
            const bytes = state.files.get(Number(pathname.slice(1)));
            if (!bytes) return new Response(null, { status: 404 });
            return new Response(new Uint8Array(bytes));
        }
        if (method === 'GET' && get) {
            const value = get(path);
            if (value !== undefined) return value instanceof Response ? value : Response.json(value);
        }
        if (path.startsWith('git/matching-refs/tags/')) {
            const prefix = path.slice('git/matching-refs/tags/'.length);
            return Response.json(
                [...refs].filter(([tag]) => tag.startsWith(prefix)).map(([tag, object]) => ({ ref: `refs/tags/${tag}`, object }))
            );
        }
        if (path.startsWith('git/tags/')) return Response.json(tags.get(path.slice('git/tags/'.length)));
        if (request === 'POST git/tags') return Response.json(annotate(body.tag, body.message, body.object));
        if (request === 'POST git/refs') {
            const name = body.ref.slice('refs/tags/'.length);
            if (refs.has(name)) return new Response(null, { status: 422 });
            refs.set(name, { type: 'tag', sha: body.sha });
            return Response.json({ ref: body.ref, object: refs.get(name) });
        }
        if (path.startsWith('git/refs/tags/')) {
            const name = path.slice('git/refs/tags/'.length);
            if (!refs.has(name)) return new Response(null, { status: 404 });
            if (method === 'DELETE') {
                refs.delete(name);
                return new Response(null, { status: 204 });
            }
            expect(body.force).toBe(true);
            refs.set(name, { type: 'tag', sha: body.sha });
            return Response.json({ ref: `refs/tags/${name}`, object: refs.get(name) });
        }
        const page = (Number(searchParams.get('page') ?? 1) - 1) * 100;
        if (request === 'GET tags') return Response.json([...refs.keys()].slice(page, page + 100).map(name => ({ name })));
        if (request === 'GET releases') return Response.json(state.releases.slice(page, page + 100));
        if (request === 'POST releases') {
            expect(body).toMatchObject({ draft: true, prerelease: true, target_commitish: state.target(body.tag_name) });
            const release = { ...body, id: ++id, assets: [] };
            state.releases.push(release);
            return Response.json(release);
        }
        const assetId = Number(/^releases\/assets\/(\d+)$/.exec(path)?.[1]);
        if (assetId) {
            if (method === 'GET') return Response.redirect(`https://release-assets.githubusercontent.com/${assetId}`, 302);
            if (method === 'DELETE') {
                for (const release of state.releases) release.assets = release.assets.filter(asset => asset.id !== assetId);
                state.files.delete(assetId);
                return new Response(null, { status: 204 });
            }
        }
        const release = state.releases.find(candidate => candidate.id === Number(path.split('/')[1]));
        if (release && path === `releases/${release.id}`) {
            if (method === 'DELETE') {
                state.releases = state.releases.filter(candidate => candidate !== release);
                return new Response(null, { status: 204 });
            }
            if (method === 'PATCH') Object.assign(release, body);
            return Response.json(release);
        }
        if (release && path === `releases/${release.id}/assets`) {
            if (method === 'GET') return Response.json(release.assets);
            expect(hostname).toBe('uploads.github.com');
            const name = String(searchParams.get('name'));
            if (release.assets.some(asset => asset.name === name)) return new Response(null, { status: 422 });
            const bytes = Buffer.from(await new Response(init?.body).arrayBuffer());
            if (state.corrupt && bytes.length) bytes[0] = (bytes[0] ?? 0) ^ 1;
            const asset = {
                id: ++id,
                name,
                state: 'uploaded',
                size: bytes.length,
                digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`
            };
            state.files.set(asset.id, bytes);
            release.assets.push(asset);
            return Response.json(asset);
        }
        throw new Error(`Неожиданный запрос: ${request}`);
    });
    return { api, state };
}
