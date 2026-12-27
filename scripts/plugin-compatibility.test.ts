import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

interface ProductManifest {
    readonly engines?: { readonly dsh?: string };
    readonly dsh?: { readonly bundle?: { readonly patch: string } };
}

function manifest(name: string): ProductManifest {
    return JSON.parse(readFileSync(new URL(`../packages/dsh-${name}/package.json`, import.meta.url), 'utf8'));
}

it.each(['agents-router', 'logger', 'openai-hub', 'proxy-provider', 'workspace-manager'])(
    'dsh-%s declares the common minimum supported host',
    name => {
        const plugin = manifest(name);
        expect(plugin.dsh?.bundle?.patch).toBe('./cordis.patch.yml');
        expect(plugin.engines?.dsh).toBe('>=0.4.0-rc.1');
    }
);

it.each(['core', 'logger-core'])('dsh-%s is a library without a DSH runtime requirement', name => {
    const library = manifest(name);
    expect(library.dsh?.bundle).toBeUndefined();
    expect(library.engines?.dsh).toBeUndefined();
});
