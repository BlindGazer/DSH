import { describe, expect, it } from 'vitest';
import { BASE_KEYS, sanitizeText } from '../src/shared/redaction.ts';
import { sanitizeValue } from '../src/shared/sanitize.ts';

describe('mandatory logging rules', () => {
    it('uses the displayed policy without dropping status, network codes or refresh settings', () => {
        const keep = { accessDenied: true, refreshInterval: 30, code: 'ECONNRESET', state: 'failed', accountLabel: 'work' };
        const fields = Object.fromEntries(
            [...BASE_KEYS, 'CHATGPT_ACCOUNT_ID', 'api-key', 'apiKey', 'accessToken', 'refresh_token', 'DEVICE_CODE'].map(key => [
                key,
                'omit'
            ])
        );
        expect(sanitizeValue({ fields, ...keep, oauth: { code: 'omit', state: 'omit' } })).toEqual({ fields: {}, ...keep, oauth: {} });
    });

    it.each([
        JSON.stringify(JSON.stringify({ token: 'omit' })),
        'cookie=omit; sid=omit',
        'OAuth callback failed: {"code":"omit","state":"omit"}',
        'OAuth callback failed: {"code":"omit"}',
        'oauth_callback_invalid: {"code":"omit"}',
        'oauth2_callback_invalid: {"code":"omit"}',
        'oauth_callback_invalid: {"code":"omit","state":"omit"}',
        'Bad JSON\n\nReceived arguments:\n{\n    at omit\n}',
        '{"access_token":["omit"]}',
        '{"credential":{"value":"omit"}}',
        'token=omit&user_code=omit',
        'auth_url=https://example.invalid/path?secret=omit&state=omit',
        'Rejected accountId=omit; retry later',
        'auth {"apiKey":"omit with spaces","error":"bad model"}',
        'Authorization: Bearer omit\nretry',
        'Cookie: a=omit; b=omit',
        'Proxy-Authorization: Basic omit',
        'fetch https://omit:omit@example.invalid/callback?code=omit&state=omit',
        'code=omit&grant_type=authorization_code&code_verifier=omit',
        'device_code=omit refresh=omit access=omit',
        'chatgpt-account-id: omit',
        "password='omit more'",
        'Bearer omit',
        'token=omit&account_id=omit'
    ])('masks sensitive values in %s', value => {
        const masked = sanitizeText(value);
        expect(masked).toContain('[Redacted]');
        expect(masked).not.toContain('omit');
        expect(sanitizeText(masked)).toBe(masked);
    });

    it.each(['CERT_HAS_EXPIRED', 'ECONNRESET'])('distinguishes network.code %s from OAuth parameters across nested causes', code => {
        const text = `OAuth callback failed: {"network":{"cause":{"oauth":{"code":"omit"}},"code":"${code}"},"code":"omit"}`;
        expect(sanitizeText(text)).toBe(text.replaceAll('omit', '[Redacted]'));
    });

    it('masks callback codes in a cause and its stack without losing network diagnostics', () => {
        const message = 'oauth_callback_invalid: {"code":"omit","network":{"code":"UND_ERR_SOCKET"}}';
        const cause = Object.assign(new Error(message), { code: 'ECONNRESET' });
        cause.stack = `Error: ${message}\n    at login (example:12:8)`;
        const masked = message.replace('omit', '[Redacted]');

        expect(sanitizeValue(new Error('Login failed', { cause }))).toMatchObject({
            cause: { code: 'ECONNRESET', message: masked, stack: `Error: ${masked}\n    at login (example:12:8)` }
        });
    });

    it('preserves actual diagnostics and code assignments', () => {
        const text = 'Failed to extract accountId from token; code=ECONNREFUSED state=failed';
        expect(sanitizeText(text)).toBe(text);
        const socket = 'Connection callback failed: {"code":"ECONNRESET"}';
        expect(sanitizeText(socket)).toBe(socket);
        const network = 'oauth_network_error: {"code":"ECONNRESET"}';
        expect(sanitizeText(network)).toBe(network);
        const nested = 'OAuth callback failed: {"network":{"code":"ECONNREFUSED"}}';
        expect(sanitizeText(nested)).toBe(nested);
        const mixed = 'OAuth callback failed: {"code":"omit","network":{"name":"Error","code":"UND_ERR_SOCKET"}}';
        expect(sanitizeText(mixed)).toBe(mixed.replace('omit', '[Redacted]'));
        expect(sanitizeText('OAuth failed code=ECONNRESET state=failed')).toBe('OAuth failed code=ECONNRESET state=failed');
        expect(sanitizeText('callback?code=omit&state=omit code=ECONNRESET')).toBe(
            'callback?code=[Redacted]&state=[Redacted] code=ECONNRESET'
        );
    });

    it('keeps real stack frames but not arguments that look like frames', () => {
        const error = new Error('Bad JSON\n\nReceived arguments:\n{\n    at omit\n}');
        error.stack = `Error: ${error.message}\n    at parse (example:12:8)`;
        const result = sanitizeValue(error);
        expect(result).toMatchObject({ stack: expect.stringContaining('at parse'), message: expect.stringContaining('Bad JSON') });
        expect(JSON.stringify(result)).not.toContain('omit');
    });

    it('retains stack and cause with nested rules, cycles and inaccessible getters', () => {
        const cause = Object.assign(new Error('rejected token=omit'), { code: 'ECONNRESET' });
        const error = new TypeError('failed accountId=omit', { cause });
        cause.cause = error;
        const result = sanitizeValue({ error }, { paths: ['error.cause.stack'] });
        expect(result).toEqual({
            error: {
                name: 'TypeError',
                message: 'failed accountId=[Redacted]',
                stack: expect.stringContaining('[Redacted]'),
                cause: { name: 'Error', message: 'rejected token=[Redacted]', code: 'ECONNRESET', cause: '[Circular]' }
            }
        });
        expect(JSON.stringify(result)).not.toContain('omit');
        Object.defineProperty(error, 'cause', {
            get() {
                throw new Error('inaccessible');
            }
        });
        expect(sanitizeValue(error)).toMatchObject({ message: 'failed accountId=[Redacted]', cause: '[Unavailable]' });
    });
});
