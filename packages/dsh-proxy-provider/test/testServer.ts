import { once } from 'node:events';
import type { Server } from 'node:net';

export async function listen(server: Server): Promise<number> {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not expose a TCP port');
    return address.port;
}

export async function closeServer(server: Server): Promise<void> {
    if (server.listening) await server[Symbol.asyncDispose]();
}
