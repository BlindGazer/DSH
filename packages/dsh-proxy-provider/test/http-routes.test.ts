import { describe, expect, it } from 'vitest';
import { readJsonBody } from '../src/host/api/httpRoutes.ts';

function parse(body: string) {
    return readJsonBody(new Request('https://shell.test/api/dsh-proxy-provider/bind', { method: 'POST', body }));
}

describe('proxy HTTP request body', () => {
    it.each(['null', '[]', '', '{"private":"unfinished'])('rejects invalid body %s without returning input', async body => {
        await expect(parse(body)).rejects.toThrow(/^Request body must be a JSON object$/);
    });

    it('keeps the 128 KiB limit in bytes for multibyte JSON', async () => {
        await expect(parse(JSON.stringify({ name: 'я'.repeat(65536) }))).rejects.toThrow('Request body too large');
    });

    it('stops reading at the local cap without waiting for the rest of the upload', async () => {
        let reads = 0;
        const body = new ReadableStream<Uint8Array>(
            {
                pull(controller) {
                    if (++reads === 1) controller.enqueue(new Uint8Array(128 * 1024 + 1));
                    else controller.error(new Error('Read past the cap'));
                }
            },
            { highWaterMark: 0 }
        );
        const init = { method: 'POST', body, duplex: 'half' } as const;
        const request = new Request('https://shell.test/api/dsh-proxy-provider/config', init);
        await expect(readJsonBody(request)).rejects.toThrow('Request body too large');
        expect(reads).toBe(1);
    });

    it('accepts null profileId to reset routing to direct connection', async () => {
        await expect(parse('{"providerId":"openai","profileId":null}')).resolves.toEqual({ providerId: 'openai', profileId: null });
    });

    it('accepts object bodies with JSON-supported values', async () => {
        await expect(parse('{"includeCredentials":true,"password":"passphrase"}')).resolves.toEqual({
            includeCredentials: true,
            password: 'passphrase'
        });
    });
});
