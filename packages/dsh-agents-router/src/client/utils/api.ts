import { PREFIX } from '../../shared/constants/constants.ts';

export async function request<T = Record<string, string | number | boolean>>(route: string, options?: RequestInit): Promise<T> {
    const response = await fetch(`${PREFIX.slice(1)}${route}`, options);
    if (!response.ok && !response.headers.get('content-type')?.includes('application/json')) throw new Error(`HTTP ${response.status}`);
    const body = (await response.json()) as Record<string, string | number | boolean>;
    if (!response.ok) {
        const errorMsg = typeof body.error === 'string' ? body.error : `HTTP ${response.status}`;
        throw new Error(errorMsg);
    }
    return body as T;
}
