import { useState } from 'react';
import { DEFAULT_TEST_URL } from '../../../../shared/constants/endpoints.ts';
import type { ProfileDraft, SanitizedProxyProfile, TestConnectionResult } from '../../../../shared/models/ProxyModels.ts';
import { createEmptyDraft, draftFromProfile, profileFromDraft } from '../../../../shared/utils/hostUtils.ts';
import { notifyProxy } from '../../../app/proxyNotifications.ts';
import { type ProxyClientSnapshot, proxyStore, safeError } from '../../../app/proxyStore.ts';
import { hasChanges, profileSession, useProfileSession } from '../profileSession.ts';

export interface DeleteConfirmState {
    readonly profile: SanitizedProxyProfile;
    readonly affectedProviders: readonly string[];
}

function validate(draft: ProfileDraft): string | null {
    const candidate = profileFromDraft(draft);
    if (!candidate.name) return 'Profile Name is required.';
    if (!candidate.host) return 'Valid proxy Host (IP or domain without scheme) is required.';
    if (!Number.isInteger(candidate.port) || candidate.port < 1 || candidate.port > 65535)
        return 'Port must be an integer between 1 and 65535.';
    return null;
}

export function useProfileActions(snap: ProxyClientSnapshot, surface: 'page' | 'models') {
    const state = useProfileSession();
    const [showPassword, setShowPassword] = useState(false);
    const [deleteConfirmProfile, setDeleteConfirmProfile] = useState<DeleteConfirmState | null>(null);
    const profiles = snap.config.profiles;
    const bindings = snap.config.providerBindings;
    const busy = state.saving || state.testing || Boolean(snap.writing);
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
        const error =
            validate(draft) ?? (!isNew && !config.profiles.some(p => p.id === draft.id) ? 'This profile no longer exists.' : null);
        if (error) {
            profileSession.update({ error });
            return false;
        }
        const owner = proxyStore.lifetime;
        const candidate = profileFromDraft(draft);
        profileSession.update({ saving: true, error: null });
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
            if (owner === proxyStore.lifetime)
                profileSession.update({
                    saving: false,
                    error: safeError(err instanceof Error ? err.message : undefined, 'Failed to save profile')
                });
            return false;
        }
    }

    async function performDeleteProfile(profileId: string) {
        if (profileSession.current.saving || profileSession.current.testing) return;
        const owner = proxyStore.lifetime;
        const config = proxyStore.snapshot.config;
        const providerBindings = { ...config.providerBindings };
        for (const [key, value] of Object.entries(providerBindings)) if (value === profileId) providerBindings[key] = null;
        profileSession.update({ saving: true });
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
        if (!candidate.host || !Number.isInteger(candidate.port) || candidate.port < 1 || candidate.port > 65535) {
            profileSession.update({ result: { ok: false, tcpOk: false, httpOk: false, failureReason: 'testInvalidProxyAddress' } });
            return;
        }
        const owner = proxyStore.lifetime;
        profileSession.update({ testing: true, result: null });
        const result: TestConnectionResult = await proxyStore
            .testConnection(candidate, testUrl)
            .catch(() => ({ ok: false, tcpOk: false, httpOk: false, failureReason: 'testRequestFailed' as const }));
        if (owner !== proxyStore.lifetime) return;
        profileSession.update({ testing: false, result });
        if (result.ok) notifyProxy('Connection established.');
        else if (result.failureReason !== 'testInvalidUrl')
            notifyProxy('Connection test failed. See the diagnostics in the editor.', 'error');
    }

    return {
        profiles,
        dirty,
        busy,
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
        setTestUrl: (testUrl: string) => profileSession.update({ testUrl, result: null, surface }),
        testing: state.testing,
        testResult: state.result,
        formError: state.error,
        saving: state.saving,
        handleRunTest,
        cancelEditProfile: profileSession.clear
    };
}

export type ProfileActionsState = ReturnType<typeof useProfileActions>;
