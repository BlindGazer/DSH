import { useState } from 'react';
import { DEFAULT_TEST_URL } from '../../../../shared/constants/endpoints.ts';
import type { ProfileDraft, ProxyProfile, SanitizedProxyProfile, TestConnectionResult } from '../../../../shared/models/ProxyModels.ts';
import { createEmptyDraft, draftFromProfile, profileFromDraft } from '../../../../shared/utils/hostUtils.ts';
import { notifyProxy } from '../../../app/proxyNotifications.ts';
import { type ProxyClientSnapshot, proxyStore, safeError } from '../../../app/proxyStore.ts';
import { hasChanges, profileSession, useProfileSession } from '../profileSession.ts';

export interface DeleteConfirmState {
    readonly profile: SanitizedProxyProfile;
    readonly affectedProviders: readonly string[];
}

function profileError({ name, host, port }: ProxyProfile) {
    if (!name) return 'name';
    if (!host) return 'host';
    if (!Number.isInteger(port) || port < 1 || port > 65535) return 'port';
    return null;
}

export function useProfileActions(snap: ProxyClientSnapshot, surface: 'page' | 'models') {
    const state = useProfileSession();
    const [showPassword, setShowPassword] = useState(false);
    const [deleteConfirmProfile, setDeleteConfirmProfile] = useState<DeleteConfirmState | null>(null);
    const profiles = snap.config.profiles;
    const bindings = snap.config.providerBindings;
    const busy = Boolean(state.saving || state.testing || snap.writing);
    const dirty = hasChanges(state);

    function edit(profileId?: string) {
        const config = proxyStore.snapshot.config;
        const profile = config.profiles.find(row => row.id === profileId);
        if (profileId && !profile) return notifyProxy('This profile no longer exists.', 'warning');
        const draft = profile ? draftFromProfile(profile) : createEmptyDraft();
        setShowPassword(false);
        profileSession.update({
            draft,
            initial: draft,
            isNew: !profile,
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
        const candidate = profileFromDraft(draft);
        const error = profileError(candidate);
        if (error) {
            profileSession.update({ error, result: null });
            return false;
        }
        if (!isNew && !config.profiles.some(p => p.id === draft.id)) {
            notifyProxy('This profile no longer exists.', 'warning');
            return false;
        }
        const owner = proxyStore.lifetime;
        profileSession.update({ saving: 'profile', error: null });
        try {
            // После потери ответа на создание тот же id уже может быть в перечитанном снимке.
            const nextProfiles =
                isNew && !config.profiles.some(p => p.id === candidate.id)
                    ? [...config.profiles, candidate]
                    : config.profiles.map(p => (p.id === candidate.id ? candidate : p));
            await proxyStore.saveConfig({ ...config, profiles: nextProfiles, defaultTestUrl: testUrl || DEFAULT_TEST_URL });
            if (owner !== proxyStore.lifetime) return false;
            profileSession.clear();
            notifyProxy('Profile saved.');
            return true;
        } catch (err) {
            if (owner === proxyStore.lifetime) {
                profileSession.update({ saving: false });
                notifyProxy(safeError(err instanceof Error ? err.message : undefined, 'Failed to save profile'), 'error');
            }
            return false;
        }
    }

    async function performDeleteProfile(profileId: string) {
        if (profileSession.current.saving || profileSession.current.testing) return;
        const owner = proxyStore.lifetime;
        const config = proxyStore.snapshot.config;
        const providerBindings = { ...config.providerBindings };
        for (const [key, value] of Object.entries(providerBindings)) if (value === profileId) providerBindings[key] = null;
        profileSession.update({ saving: { deleting: profileId } });
        try {
            await proxyStore.saveConfig({ ...config, profiles: config.profiles.filter(p => p.id !== profileId), providerBindings });
            if (owner !== proxyStore.lifetime) return;
            if (profileSession.current.draft?.id === profileId) profileSession.clear();
            setDeleteConfirmProfile(null);
            notifyProxy('Profile deleted.');
        } catch {
            if (owner === proxyStore.lifetime) notifyProxy('Failed to delete profile', 'error');
        } finally {
            if (owner === proxyStore.lifetime) profileSession.update({ saving: false });
        }
    }

    function requestDeleteProfile(profile: SanitizedProxyProfile) {
        if (profile.id === state.draft?.id && dirty) return notifyProxy('Save or cancel edits before deleting.', 'warning');
        const affectedProviders = Object.entries(bindings)
            .filter(([, id]) => id === profile.id)
            .flatMap(([id]) => {
                const linked = snap.providers.filter(p => (p.bindingId ?? p.id) === id);
                return linked.length ? linked.map(p => p.name) : [id];
            });
        if (affectedProviders.length) setDeleteConfirmProfile({ profile, affectedProviders });
        else void performDeleteProfile(profile.id);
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
        if (result.ok) notifyProxy('Connection established.');
        else if (!field) notifyProxy('Connection test failed. See the diagnostics in the editor.', 'error');
    }

    return {
        profiles,
        dirty,
        busy,
        refreshing: !state.saving && snap.writing && !snap.writing.binding && snap.writing.phase === 'refreshing',
        edit,
        save,
        deleteConfirmProfile,
        setDeleteConfirmProfile,
        performDeleteProfile,
        requestDeleteProfile,
        editingDraft: state.draft,
        isNewDraft: state.isNew,
        showPassword,
        setShowPassword,
        setEditingDraft: (draft: ProfileDraft) => {
            if (!draft.authEnabled) setShowPassword(false);
            profileSession.update({ draft, result: null, error: null, surface });
        },
        testUrl: state.testUrl,
        setTestUrl: (testUrl: string) => profileSession.update({ testUrl, result: null, error: null, surface }),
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
