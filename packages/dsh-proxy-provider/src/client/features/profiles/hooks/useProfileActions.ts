import { useRef, useState } from 'react';
import { DEFAULT_TEST_URL } from '../../../../shared/constants/endpoints.ts';
import type { ProfileDraft, ProxyProfile, SanitizedProxyProfile, TestConnectionResult } from '../../../../shared/models/ProxyModels.ts';
import { createEmptyDraft, draftFromProfile, profileFromDraft } from '../../../../shared/utils/hostUtils.ts';
import { notifyProxy } from '../../../app/proxyNotifications.ts';
import { hasCurrentSettings, type ProxyClientSnapshot, proxyStore, UnconfirmedWriteError } from '../../../app/proxyStore.ts';
import { type DeleteConfirmation, deleteConfirmation } from '../deleteConfirmation.ts';
import { hasChanges, profileSession, useProfileSession } from '../profileSession.ts';

interface MissingSelection {
    readonly missing: string;
}

function profileError({ name, host, port }: ProxyProfile) {
    if (!name) return 'name';
    if (!host) return 'host';
    if (!Number.isInteger(port) || port < 1 || port > 65535) return 'port';
    return null;
}

export function useProfileActions(snap: ProxyClientSnapshot, surface: 'page' | 'models') {
    const state = useProfileSession();
    const editorHead = useRef<HTMLDivElement>(null);
    const [showPassword, setShowPassword] = useState(false);
    const [selection, setRequested] = useState<DeleteConfirmation | MissingSelection | null>(null);
    const requested = selection && 'identity' in selection ? selection : null;
    const missingSelection = selection && 'missing' in selection ? selection.missing : null;
    const deleteConfirmProfile = requested && deleteConfirmation(snap, requested.profileId);
    const profiles = snap.config.profiles;
    const busy = Boolean(state.saving || state.testing || snap.writing);
    const dirty = hasChanges(state);
    const missingProfile = Boolean(state.draft && !state.isNew && !profiles.some(p => p.id === state.draft?.id));

    // При внешнем удалении оставляем только пояснение, чтобы возврат того же id не открыл старое подтверждение.
    if (requested && !deleteConfirmProfile && !busy && hasCurrentSettings(snap)) {
        setRequested(state.draft?.id === requested.profileId ? null : { missing: requested.profileId });
    } else if (missingSelection && (state.saving === 'transfer' || profiles.some(p => p.id === missingSelection))) {
        setRequested(null);
    }

    function edit(profileId?: string) {
        const config = proxyStore.snapshot.config;
        const profile = config.profiles.find(row => row.id === profileId);
        if (profileId && !profile) return setRequested({ missing: profileId });
        setRequested(null);
        const draft = profile ? draftFromProfile(profile) : createEmptyDraft();
        setShowPassword(false);
        profileSession.update({
            draft,
            initial: draft,
            isNew: !profile,
            deleteBlocked: false,
            surface,
            error: null,
            result: null,
            testUrl: config.defaultTestUrl,
            initialUrl: config.defaultTestUrl
        });
    }

    async function save(): Promise<boolean> {
        const { draft, testUrl, isNew, saving, testing } = profileSession.current;
        if (!draft || draft !== state.draft || saving || testing || proxyStore.snapshot.error === 'proxyOwnerRequired') return false;
        const config = proxyStore.snapshot.config;
        const exists = config.profiles.some(p => p.id === draft.id);
        if (!isNew && !exists) return false;
        const candidate = profileFromDraft(draft);
        const error = profileError(candidate);
        if (error) {
            profileSession.update({ error, result: null });
            return false;
        }
        const owner = proxyStore.lifetime;
        profileSession.update({ saving: 'profile', error: null });
        try {
            // После потери ответа на создание тот же id уже может быть в перечитанном снимке.
            const nextProfiles = exists
                ? config.profiles.map(p => (p.id === candidate.id ? candidate : p))
                : [...config.profiles, candidate];
            await proxyStore.saveConfig({ ...config, profiles: nextProfiles, defaultTestUrl: testUrl || DEFAULT_TEST_URL });
            if (owner !== proxyStore.lifetime) return false;
            profileSession.clear();
            return true;
        } catch (failure) {
            if (owner === proxyStore.lifetime) {
                profileSession.update({ saving: false });
                notifyProxy(failure instanceof UnconfirmedWriteError ? 'saveUnconfirmed' : 'Failed to save profile', 'error');
            }
            return false;
        }
    }

    async function deleteProfile(target: DeleteConfirmation, step: 'request' | 'confirm') {
        const { profileId, bindingIds } = target;
        const owner = proxyStore.lifetime;
        const current = proxyStore.snapshot;
        if (profileSession.current.saving || profileSession.current.testing || current.writing || !hasCurrentSettings(current)) return;
        if (profileSession.current.draft?.id === profileId && profileSession.dirty) {
            setRequested(null);
            profileSession.update({ deleteBlocked: true });
            editorHead.current?.scrollIntoView?.({ block: 'center' });
            return;
        }
        // Между отрисовкой и нажатием мог прийти новый снимок, в том числе для удаления без окна.
        if ((step === 'request' && bindingIds.length > 0) || deleteConfirmation(current, profileId)?.identity !== target.identity) {
            setRequested(target);
            return;
        }
        const { config } = current;
        const providerBindings = { ...config.providerBindings };
        for (const key of bindingIds) providerBindings[key] = null;
        profileSession.update({ saving: { deleting: profileId } });
        try {
            await proxyStore.saveConfig({ ...config, profiles: config.profiles.filter(p => p.id !== profileId), providerBindings });
            if (owner !== proxyStore.lifetime) return;
            if (profileSession.current.draft?.id === profileId) profileSession.clear();
            setRequested(null);
            if (bindingIds.length) notifyProxy('deleteSuccess', 'success', bindingIds.length);
        } catch (failure) {
            if (owner !== proxyStore.lifetime) return;
            const latest = proxyStore.snapshot;
            const currentList = !latest.writing && hasCurrentSettings(latest);
            const removed = currentList && !latest.config.profiles.some(p => p.id === profileId);
            if (failure instanceof UnconfirmedWriteError || !currentList || removed) {
                setRequested(null);
                notifyProxy(removed ? 'deleteUnconfirmed' : 'deleteUnknown', 'error');
            } else notifyProxy('Failed to delete profile', 'error');
        } finally {
            if (owner === proxyStore.lifetime) profileSession.update({ saving: false });
        }
    }

    function requestDeleteProfile(profile: SanitizedProxyProfile) {
        const target = deleteConfirmation(snap, profile.id);
        if (target) void deleteProfile(target, 'request');
    }

    async function handleRunTest() {
        const { draft, testUrl, saving, testing } = profileSession.current;
        if (!draft || draft !== state.draft || saving || testing) return;
        const candidate = profileFromDraft(draft);
        const error = profileError(candidate);
        if (error) {
            profileSession.update({ error, result: null });
            return;
        }
        const owner = proxyStore.lifetime;
        profileSession.update({ testing: true, result: null, error: null });
        const result: TestConnectionResult = await proxyStore
            .testConnection(candidate, testUrl)
            .catch(() => ({ ok: false, tcpOk: false, httpOk: false, failureReason: 'testRequestFailed' as const }));
        if (owner !== proxyStore.lifetime) return;
        const field =
            result.failureReason === 'testInvalidUrl' ? 'url' : result.failureReason === 'testInvalidProxyAddress' ? 'host' : null;
        profileSession.update({ testing: false, result, error: field });
    }

    return {
        profiles,
        editorHead,
        missingProfile,
        missingSelection: Boolean(missingSelection),
        deleteBlocked: state.deleteBlocked,
        dirty,
        busy,
        refreshing: !state.saving && snap.writing && !snap.writing.binding && snap.writing.phase === 'refreshing',
        edit,
        save,
        deleteConfirmProfile,
        assignmentsChanged: requested?.identity !== deleteConfirmProfile?.identity,
        cancelDelete: () => setRequested(null),
        confirmDelete: () => {
            if (deleteConfirmProfile) void deleteProfile(deleteConfirmProfile, 'confirm');
        },
        requestDeleteProfile,
        editingDraft: state.draft,
        isNewDraft: state.isNew,
        showPassword,
        setShowPassword,
        setEditingDraft: (draft: ProfileDraft) => {
            if (!draft.authEnabled) setShowPassword(false);
            profileSession.update({ draft, deleteBlocked: false, result: null, error: null, surface });
        },
        testUrl: state.testUrl,
        setTestUrl: (testUrl: string) => profileSession.update({ testUrl, deleteBlocked: false, result: null, error: null, surface }),
        testing: state.testing,
        testResult: state.result,
        formError: state.error,
        saving: state.saving === 'profile',
        transferring: state.saving === 'transfer',
        deleting: typeof state.saving === 'object' ? state.saving.deleting : undefined,
        handleRunTest,
        cancelEditProfile: profileSession.clear
    };
}

export type ProfileActionsState = ReturnType<typeof useProfileActions>;
