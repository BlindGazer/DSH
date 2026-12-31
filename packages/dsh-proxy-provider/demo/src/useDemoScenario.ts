import { useEffect, useMemo, useState } from 'react';
import type { FileTransfer } from '../../src/client/features/import-export/hooks/useImportExportHandlers.ts';
import { type createDemoBackend, demoFiles, type Failure, type FileChoice, readExample, samples } from '../../test/fixtures/demoBackend.ts';

type Backend = ReturnType<typeof createDemoBackend>;
type Scenario = Parameters<Backend['reset']>[0];
type Choose = (choice: FileChoice | null) => void;

export function useDemoScenario(backend: Backend, modalOpen: false | 'models', active: string) {
    const [scenario, setScenario] = useState<Scenario>('normal');
    const [models, setModels] = useState(false);
    const [failure, setFailure] = useState<Failure>();
    const [choose, setChoose] = useState<Choose>();
    const [downloads, setDownloads] = useState(0);
    if (modalOpen && !models) setModels(true);

    // Фон недоступен, пока открыто окно из моделей или с карточки провайдера.
    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
            if (event.code === 'KeyP') backend.removeEditedProfile();
            else if (event.code === 'KeyB') backend.addStudioAssignment();
            else if (event.code === 'Digit1') backend.removeProfile('studio');
            else if (event.code === 'Digit2') backend.removeProfile('build');
            else if (event.code === 'KeyR') {
                choose?.(null);
                backend.revokeAccess();
            } else return;
            event.preventDefault();
        }
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [backend, choose]);

    const form = useMemo(() => {
        async function pickFile() {
            const choice = await new Promise<FileChoice | null>(resolve => setChoose(() => resolve));
            setChoose(undefined);
            return readExample(choice);
        }

        const sample = scenario === 'slow' || scenario === 'revokeImport' ? samples[scenario].sample : demoFiles.sample;
        const files: FileTransfer = {
            sample: scenario === 'chooseFile' ? pickFile : sample,
            download() {
                backend.startDownload();
                setDownloads(count => count + 1);
            }
        };
        return { active, files };
    }, [active, scenario, backend]);
    return {
        scenario,
        form,
        choose,
        downloads,
        failure,
        toggleFailure(key: Failure) {
            const next = key === failure ? undefined : key;
            setFailure(next);
            backend.failNext(next, next && (() => setFailure(undefined)));
        },
        models,
        showCards: () => setModels(true),
        showPage: () => setModels(false),
        select(value: Scenario) {
            choose?.(null);
            backend.reset(value);
            setDownloads(0);
            setFailure(undefined);
            setScenario(value);
        }
    };
}
