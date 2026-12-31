import { Button, type DshLocalizedSlotProps, IconButton, Spinner, TrashIcon } from '@kalex/dsh-core';
import type { ReactNode } from 'react';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import { useEditorFocus } from '../hooks/useEditorFocus.ts';
import type { ProfileActionsState } from '../hooks/useProfileActions.ts';
import { ProfileEditor } from './ProfileEditor.tsx';

interface ProfilesSectionProps extends DshLocalizedSlotProps {
    readonly active: string;
    readonly actions: ProfileActionsState;
    readonly blocked: boolean;
    readonly onEdit: (profileId: string) => void;
    readonly transferActions: ReactNode;
    readonly children: ReactNode;
}

export function ProfilesSection({ t, active, actions, onEdit, blocked, transferActions, children }: ProfilesSectionProps) {
    const { profiles, editingDraft, busy } = actions;
    const section = useEditorFocus(editingDraft?.id, actions.formError, blocked);
    return (
        <section className={proxyClasses('section')} ref={section}>
            <div className={proxyClasses('profileHead')} data-profile-actions>
                <h3 className={proxyClasses('sectionTitle')}>
                    {t('Profiles')}
                    <span className={proxyClasses('count')}>{new Intl.NumberFormat(active).format(profiles.length)}</span>
                    {actions.refreshing && !blocked && <Spinner size="small" />}
                </h3>
                {transferActions}
                {!editingDraft && (
                    <Button variant="primary" disabled={busy} onClick={() => actions.edit()}>
                        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5">
                            <path d="M8 2v12M2 8h12" />
                        </svg>
                        {t('Add profile')}
                    </Button>
                )}
            </div>
            {children}
            {actions.missingSelection && (
                <div role="alert" className={proxyClasses('alert', 'alertWarn')}>
                    {t('This profile no longer exists.')}
                </div>
            )}
            {!profiles.length && !editingDraft && (
                <div className={proxyClasses('alert', 'alertInfo')}>
                    {t('Create an HTTP, HTTPS or SOCKS5 profile. All connections are currently direct.')}
                </div>
            )}
            {profiles.length > 0 && (
                <div className={proxyClasses('list')}>
                    {profiles.map(profile => (
                        <div key={profile.id} className={proxyClasses('row')} data-profile={profile.id}>
                            <div className={proxyClasses('details')}>
                                <strong>{profile.name}</strong>
                                <div className={proxyClasses('hostSub')}>
                                    <code>{`${profile.protocol.toUpperCase()} / ${profile.host}:${profile.port}`}</code>
                                    {profile.auth.enabled &&
                                        (profile.auth.hasCredentials
                                            ? ` / ${t('profileAuth', { username: profile.auth.usernameMask || t('Encrypted') })}`
                                            : ` / ${t('Credentials missing')}`)}
                                    {profile.ignoreSslErrors && ` / ${t('TLS verification disabled')}`}
                                </div>
                            </div>
                            <div className={proxyClasses('tools')}>
                                <Button disabled={busy || editingDraft?.id === profile.id} onClick={() => onEdit(profile.id)}>
                                    {t(editingDraft?.id === profile.id ? 'Editing' : 'Edit')}
                                </Button>
                                <IconButton
                                    tooltip={t('Delete')}
                                    tooltipSide="right"
                                    disabled={busy}
                                    variant="danger"
                                    className={proxyClasses('deleteProfile')}
                                    onClick={() => actions.requestDeleteProfile(profile)}>
                                    {actions.deleting === profile.id && !actions.deleteConfirmProfile ? (
                                        <Spinner size="small" />
                                    ) : (
                                        <TrashIcon />
                                    )}
                                </IconButton>
                            </div>
                        </div>
                    ))}
                </div>
            )}
            {editingDraft && <ProfileEditor key={editingDraft.id} active={active} t={t} editingDraft={editingDraft} actions={actions} />}
        </section>
    );
}
