import http from 'node:http';
import net from 'node:net';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { testProxyConnection } from '../src/host/services/connectionTest.ts';
import { createProviderProxyController } from '../src/host/services/controller.ts';
import { closeServer, listen } from './testServer.ts';

const host = '127.0.0.1';
const auth = { enabled: true, username: 'fixture-user', password: 'fixture-pass' };

function forwardSocks(socket: net.Socket, connect: Buffer, targetPort: number) {
    const user = Buffer.from(auth.username);
    const pass = Buffer.from(auth.password);
    const frames = [
        { request: Buffer.from([5, 2, 0, 2]), reply: [5, 2] },
        { request: Buffer.from([1, user.length, ...user, pass.length, ...pass]), reply: [1, 0] },
        { request: connect, reply: [5, 0, 0, 1, 127, 0, 0, 1, 0, 0] }
    ];
    let buffer = Buffer.alloc(0);
    function onData(chunk: Buffer) {
        const frame = frames[0];
        buffer = Buffer.concat([buffer, chunk]);
        if (!frame?.request.subarray(0, buffer.length).equals(buffer)) {
            socket.off('data', onData);
            socket.end(Buffer.from([5, 0xff, 0, 1]));
            return;
        }
        if (buffer.length < frame.request.length) return;
        frames.shift();
        buffer = Buffer.alloc(0);
        socket.write(Buffer.from(frame.reply));
        if (frames.length) return;
        socket.off('data', onData);
        // Даже для доменного CONNECT трафик направляем только на локальный тестовый сервер.
        const upstream = net.createConnection({ host, port: targetPort });
        socket.once('close', () => upstream.destroy());
        upstream.once('error', () => socket.destroy());
        socket.pipe(upstream).pipe(socket);
    }
    socket.on('data', onData);
}

it('tunnels URL and native Request fetches through authenticated SOCKS5 but leaves Direct untouched', async ({ onTestFinished }) => {
    const target = http.createServer((request, response) => {
        response.setHeader('Connection', 'close');
        response.write(`${request.method} ${request.url}`);
        if (request.headers['x-test']) response.write(` ${request.headers['x-test']}: `);
        request.pipe(response);
    });
    const targetPort = await listen(target);
    onTestFinished(() => closeServer(target));
    const domain = 'http://target.test:8443';
    const ipv4 = `http://${host}:${targetPort}`;
    const direct = `http://localhost:${targetPort}`;
    const domainConnect = Buffer.from([5, 1, 0, 3, 11, ...Buffer.from('target.test'), 8443 >> 8, 8443 & 255]);
    const ipv4Connect = Buffer.from([5, 1, 0, 1, 127, 0, 0, 1, targetPort >> 8, targetPort & 255]);
    let connections = 0;
    const socks = net.createServer(socket => {
        connections += 1;
        forwardSocks(socket, connections === 1 ? domainConnect : ipv4Connect, targetPort);
    });
    const port = await listen(socks);
    onTestFinished(() => closeServer(socks));
    const profile = { id: 'proxy', name: 'Proxy', protocol: 'socks5', host, port, auth };
    const providerBindings = { domain: profile.id, ipv4: profile.id, direct: null };
    const controller = createProviderProxyController({
        storagePath: join(testTempDir(), 'proxy.json'),
        masterKeyPath: join(testTempDir(), 'master.key'),
        extraProviders: { domain: { baseUrl: domain }, ipv4: { baseUrl: ipv4 }, direct: { baseUrl: direct } },
        initialConfig: { profiles: [profile], providerBindings }
    });
    onTestFinished(() => controller.dispose());
    await controller.refreshRouting();
    controller.installFetchInterceptor();

    const models = await globalThis.fetch(`${domain}/models`);
    expect(models.status).toBe(200);
    expect(await models.text()).toBe('GET /models');
    expect(connections).toBe(1);

    await controller.updateConfig({
        profiles: [{ ...profile, name: 'Renamed', auth: { enabled: true, username: '', password: '' } }],
        providerBindings
    });
    expect(controller.resolveProfileForUrl(ipv4)?.auth).toEqual(auth);
    const request = new Request(`${ipv4}/chat`, { method: 'POST', headers: { 'x-test': 'native' }, body: 'payload' });
    const chat = await globalThis.fetch(request);
    expect(chat.status).toBe(200);
    expect(await chat.text()).toBe('POST /chat native: payload');
    expect(connections).toBe(2);

    const bypass = await globalThis.fetch(`${direct}/models`);
    expect(bypass.status).toBe(200);
    expect(await bypass.text()).toBe('GET /models');
    expect(connections).toBe(2);
});

it('stops before HTTP when the proxy TCP port is closed', async () => {
    const server = net.createServer();
    const port = await listen(server);
    await closeServer(server);
    const fetchImpl = vi.fn(async () => ({ status: 200 }));

    const result = await testProxyConnection(
        { id: 'dead', name: 'Dead', protocol: 'http', host, port, ignoreSslErrors: false },
        'http://target.test',
        fetchImpl
    );

    expect(result).toMatchObject({ ok: false, tcpOk: false, httpOk: false, failureReason: 'testTcpUnreachable' });
    expect(fetchImpl).not.toHaveBeenCalled();
});
