import { useEffect, useRef, useState } from 'react';
import { InvalidRouterResponse, reportProjectFailure } from '../../../app/routerLogger.ts';
import { routerApi } from '../services/routerApi.ts';

export type AuditLog = { status: 'loading' | 'failed' } | { status: 'ready'; text: string };

const loading: AuditLog = { status: 'loading' };
const empty: AuditLog = { status: 'ready', text: '' };

export function useRouterAuditLog(sessionId: string, active: boolean) {
    const [audit, setAudit] = useState<AuditLog>(loading);
    const reading = useRef<AbortController | undefined>(undefined);
    useEffect(() => {
        if (!active) return undefined;
        const controller = new AbortController();
        reading.current = controller;
        void routerApi
            .loadAudit(sessionId, controller.signal)
            .then(result => {
                if (controller.signal.aborted) return;
                if (typeof result?.text !== 'string' || (result.ok !== undefined && result.ok !== true))
                    throw new InvalidRouterResponse('Invalid log response');
                setAudit({ status: 'ready', text: result.text });
            })
            .catch(cause => {
                if (controller.signal.aborted) return;
                reportProjectFailure('load_log', cause instanceof Error ? cause : undefined);
                setAudit({ status: 'failed' });
            });
        return () => {
            controller.abort();
            reading.current = undefined;
            setAudit(loading);
        };
    }, [active, sessionId]);
    function discardAudit() {
        // После ухода со вкладки её следующее открытие начнётся с нового чтения.
        if (!reading.current) return;
        reading.current.abort();
        setAudit(empty);
    }
    return { audit: active ? audit : empty, discardAudit };
}
