import { Button, type DshLocalizedSlotProps, TextField } from '@kalex/dsh-core';
import { useId } from 'react';
import type { ProfileDraft } from '../../../../shared/models/ProxyModels.ts';
import { proxyClasses } from '../../../app/proxyStyles.ts';

export interface ProfileCredentialsFieldsProps extends DshLocalizedSlotProps {
    readonly editingDraft: ProfileDraft;
    readonly setEditingDraft: (next: ProfileDraft) => void;
    readonly showPassword: boolean;
    readonly setShowPassword: (next: boolean) => void;
    readonly disabled: boolean;
}

export function ProfileCredentialsFields({
    editingDraft,
    setEditingDraft,
    showPassword,
    setShowPassword,
    t,
    disabled
}: ProfileCredentialsFieldsProps) {
    const passwordId = useId();
    const usernameId = useId();
    return (
        <>
            <div className={proxyClasses('grid')}>
                <label htmlFor={usernameId} className={proxyClasses('field')}>
                    {editingDraft.hasCredentials ? t('savedUsername', { username: editingDraft.usernameMask || t('Yes') }) : t('Username')}
                    <TextField
                        id={usernameId}
                        disabled={disabled}
                        autoComplete="off"
                        placeholder={t('Enter username')}
                        value={editingDraft.username}
                        onChange={username => setEditingDraft({ ...editingDraft, username })}
                    />
                </label>
                <div className={proxyClasses('field')}>
                    <label htmlFor={passwordId}>{t(editingDraft.hasCredentials ? 'Password (saved encrypted)' : 'Password')}</label>
                    <div className={proxyClasses('passwordField')}>
                        <TextField
                            id={passwordId}
                            disabled={disabled}
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder={t('Enter password')}
                            value={editingDraft.password}
                            onChange={password => setEditingDraft({ ...editingDraft, password })}
                        />
                        <Button disabled={disabled} onClick={() => setShowPassword(!showPassword)}>
                            {t(showPassword ? 'Hide' : 'Show')}
                        </Button>
                    </div>
                </div>
            </div>
            {editingDraft.hasCredentials && (
                <small className={proxyClasses('hostSub')}>
                    {t('Leave both fields blank to keep saved credentials. Entering either value replaces both.')}
                </small>
            )}
        </>
    );
}
