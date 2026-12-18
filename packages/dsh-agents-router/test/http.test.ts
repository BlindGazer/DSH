import { assert, test } from 'vitest';
import { routerRoutes } from '../src/host/api/httpRoutes.ts';

interface ResponseBody {
    error?: string;
    text?: string;
    sessionId?: string;
    filePath?: string;
    settings?: { theme?: string };
}

interface RequestOptions {
    method?: string;
    body?: string | object;
    headers?: Record<string, string>;
}

function makeHandler(reveal?: (signal: AbortSignal) => Promise<void>) {
    const calls: string[][] = [];
    const lifetime = new AbortController();
    const handler = routerRoutes(
        {
            state: async sessionId => ({ sessionId }),
            globalSettings: async () => ({ settings: { theme: 'auto' } }),
            saveGlobalSettings: async settings => ({ ok: true, settings }),
            audit: async sessionId => ({ ok: true, text: `log:${sessionId}` }),
            deleteAudit: async sessionId => ({ ok: true, sessionId }),
            saveSettings: async (sessionId, settings) => ({ ok: true, sessionId, settings }),
            refresh: async sessionId => ({ ok: true, sessionId }),
            reinitialize: async sessionId => ({ ok: true, sessionId }),
            reset: async sessionId => ({ ok: true, sessionId }),
            diagnose: async (sessionId, filePath) => ({ ok: true, sessionId, filePath }),
            openFile: async (sessionId, filePath, signal) => {
                await reveal?.(signal);
                return { ok: true, sessionId, filePath };
            },
            workset: async (...args) => {
                calls.push(args);
                return { ok: true };
            }
        },
        lifetime.signal,
        route => assert.fail(`Unexpected failure: ${route}`)
    );
    return { handler, calls, lifetime };
}

async function request(handler: ReturnType<typeof routerRoutes>, url: string, options: RequestOptions = {}) {
    const target = new URL(`https://fixture.invalid/api${url}`);
    const route = handler.find(item => item.path === target.pathname);
    assert.isDefined(route);
    const method = options.method ?? 'GET';
    assert.include(route.methods, method);
    const response = await route.fetch(
        new Request(target, {
            method,
            headers: { host: target.host, ...options.headers },
            ...(options.body === undefined ? {} : { body: typeof options.body === 'string' ? options.body : JSON.stringify(options.body) })
        })
    );
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body: ResponseBody = JSON.parse(await response.text());
    return { status: response.status, body };
}

test('serves state and validates mutating route bodies', async () => {
    const { handler, calls } = makeHandler();
    const state = await request(handler, '/agents-router/state?sessionId=s-1');
    assert.equal(state.status, 200);
    assert.deepEqual(state.body, { sessionId: 's-1' });
    assert.equal((await request(handler, '/agents-router/global-settings')).body.settings?.theme, 'auto');
    assert.equal((await request(handler, '/agents-router/audit?sessionId=s-1')).body.text, 'log:s-1');
    const savedGlobal = await request(handler, '/agents-router/global-settings', { method: 'POST', body: { settings: { theme: 'dark' } } });
    assert.equal(savedGlobal.body.settings?.theme, 'dark');
    const deleted = await request(handler, '/agents-router/audit/delete', { method: 'POST', body: { sessionId: 's-1' } });
    assert.equal(deleted.status, 200);
    const reinitialized = await request(handler, '/agents-router/reinitialize', { method: 'POST', body: { sessionId: 's-1' } });
    assert.equal(reinitialized.status, 200);
    assert.equal(reinitialized.body.sessionId, 's-1');
    const opened = await request(handler, '/agents-router/open-file', {
        method: 'POST',
        body: { sessionId: 's-1', path: 'D:\\repo\\agents\\rules\\ponytail.md' }
    });
    assert.equal(opened.status, 200);
    assert.equal(opened.body.filePath, 'D:\\repo\\agents\\rules\\ponytail.md');

    const invalid = await request(handler, '/agents-router/workset', {
        method: 'POST',
        body: { sessionId: 's-1', action: 'bogus', path: 'src/a.js' }
    });
    assert.equal(invalid.status, 400);
    assert.deepEqual(calls, []);

    const badSettings = await request(handler, '/agents-router/settings', { method: 'POST', body: { sessionId: 's-1', settings: [] } });
    assert.equal(badSettings.status, 400);

    const added = await request(handler, '/agents-router/workset', {
        method: 'POST',
        body: { sessionId: 's-1', action: 'add', path: 'src/a.js' }
    });
    assert.equal(added.status, 200);
    assert.deepEqual(calls, [['s-1', 'add', 'src/a.js']]);
});

test.each(['request', 'unload'])('cancels an in-flight reveal on %s cancellation', async source => {
    const started = Promise.withResolvers<AbortSignal>();
    const { handler, lifetime } = makeHandler(
        signal =>
            new Promise((_resolve, reject) => {
                started.resolve(signal);
                signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
            })
    );
    const route = handler.find(item => item.path === '/api/agents-router/open-file');
    assert.isDefined(route);
    const client = new AbortController();
    const pending = route.fetch(
        new Request(`https://fixture.invalid${route.path}`, {
            method: 'POST',
            signal: client.signal,
            body: JSON.stringify({ sessionId: 's-1', path: 'rule.md' })
        })
    );
    const signal = await started.promise;
    (source === 'request' ? client : lifetime).abort();
    assert.isTrue(signal.aborted);
    assert.equal((await pending).status, 499);
});

test('rejects cross-origin calls and oversized or malformed JSON', async () => {
    const { handler } = makeHandler();
    const cross = await request(handler, '/agents-router/state?sessionId=s-1', { headers: { 'sec-fetch-site': 'cross-site' } });
    assert.equal(cross.status, 403);
    const foreignOrigin = await request(handler, '/agents-router/state?sessionId=s-1', { headers: { origin: 'http://attacker.example' } });
    assert.equal(foreignOrigin.status, 403);
    const oversized = await request(handler, '/agents-router/reset', {
        method: 'POST',
        body: `{"sessionId":"s-1","extra":"${'x'.repeat(65_536)}"}`
    });
    assert.equal(oversized.status, 413);
    const malformed = await request(handler, '/agents-router/reset', { method: 'POST', body: '{' });
    assert.equal(malformed.status, 400);
});
