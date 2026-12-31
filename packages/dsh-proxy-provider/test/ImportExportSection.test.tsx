import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ImportExportSection } from '../src/client/features/import-export/components/ImportExportSection.tsx';
import type { ImportExportHandlersState } from '../src/client/features/import-export/hooks/useImportExportHandlers.ts';

describe('ImportExportSection (encrypted transfer prompts)', () => {
    it.each([
        { importing: false, buttons: ['Cancel', 'Download Export'] },
        { importing: true, buttons: ['Cancel', 'Import Without Credentials', 'Decrypt &amp; Import'] }
    ])('puts the primary action last (import=$importing)', ({ importing, buttons }) => {
        const io: ImportExportHandlersState = {
            importing,
            exportOpen: !importing,
            fileInputRef: { current: null },
            password: '',
            error: null,
            passwordError: null,
            withCredentials: true,
            chooseFile: false,
            sampleMode: false,
            reset: vi.fn(),
            confirmImport: vi.fn(),
            confirmExport: vi.fn(),
            setPassword: vi.fn(),
            setWithCredentials: vi.fn(),
            openExport: vi.fn(),
            openImport: vi.fn(),
            handleFile: vi.fn()
        };
        const markup = renderToStaticMarkup(<ImportExportSection t={key => key} io={io} busy={false} />);
        expect(Array.from(markup.matchAll(/<button\b[^>]*>([^<]+)<\/button>/g), match => match[1])).toStrictEqual(buttons);
        expect(markup).toContain('type="password"');
    });
});
