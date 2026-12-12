import {
    Button,
    Checkbox,
    type DshActiveLocale,
    IconButton,
    LinearProgress,
    Modal,
    RefreshIcon,
    TextField,
    Tooltip
} from '@kalex/dsh-core';
import { accountName } from '../../../shared/accountIdentity.ts';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { TestId } from '../../../shared/constants/testId.ts';
import type { AccountSnapshot } from '../../../shared/remote.ts';
import { AccountIdentityFields } from './AccountIdentityFields.tsx';
import styles from './codexStyles.module.scss';
import { formatQuotaReset } from './formatQuotaReset.ts';
import { useCodexAccountCard } from './hooks/useCodexAccountCard.ts';
import type { OpenAICodexController } from './openAICodexRuntime.ts';
export interface CodexAccountCardProps {
    readonly account: AccountSnapshot;
    readonly controller: OpenAICodexController;
    readonly locale: DshActiveLocale;
    readonly text: (key: OpenAICodexText) => string;
    readonly title: string;
    readonly onClose: () => void;
    readonly onRenamed: (previousLabel: string, newLabel: string) => void;
}
export function CodexAccountCard({ account, controller, locale, text, title, onClose, onRenamed }: CodexAccountCardProps) {
    const panel = useCodexAccountCard(account, controller, text, onRenamed);
    if (panel.renameOpen) {
        return (
            <Modal
                key="rename"
                open
                onClose={panel.cancelRename}
                title={text('renameTitle')}
                closeLabel={text('close')}
                {...(styles.modalCard ? { cardClassName: styles.modalCard } : {})}>
                <div className={styles.modalBody}>
                    <AccountIdentityFields identity={panel.identity} text={text} disabled={panel.busy} />
                </div>
                <footer className={styles.modalFooter} data-testid={TestId.OpenAIHub.ModalFooter}>
                    {panel.error ? <p>{panel.error}</p> : null}
                    <div className={styles.actionsRight}>
                        <Button disabled={panel.busy} onClick={panel.cancelRename}>
                            {text('cancel')}
                        </Button>
                        <Button variant="primary" disabled={panel.busy || panel.identity.invalid} onClick={() => void panel.saveRename()}>
                            {text(panel.busy ? 'working' : 'save')}
                        </Button>
                    </div>
                </footer>
            </Modal>
        );
    }
    const number = new Intl.NumberFormat(locale);
    const percent = new Intl.NumberFormat(locale, { style: 'percent' });
    const weeklyLimit = account.usageLimits.find(limit => limit.windowSeconds === 604_800);
    const settings = (
        <section className={`${styles.panel} ${styles.modalLayout}`} data-testid={`${TestId.OpenAIHub.Account}-${account.accountLabel}`}>
            <div className={styles.modalBody}>
                <section className={styles.card} data-testid={`${TestId.OpenAIHub.Usage}-${account.accountLabel}`}>
                    <h3 id={`${panel.labelId}-usage`}>{text('usage')}</h3>
                    <div className={styles.quotaList}>
                        {account.usageLimits.map(limit => {
                            const remainingPercent = Math.max(0, Math.min(100, Math.round(100 - limit.usedPercent)));
                            const label =
                                limit === weeklyLimit
                                    ? text('weeklyLimit')
                                    : limit.windowSeconds === 18_000
                                      ? text('fiveHourLimit')
                                      : limit.name;
                            return (
                                <div className={styles.quotaItem} key={`${limit.name}-${limit.windowSeconds}`}>
                                    <div className={styles.quotaLabel}>
                                        <span>{label}</span>
                                        <span className={styles.linearUsageValue}>{percent.format(remainingPercent / 100)}</span>
                                    </div>
                                    <Tooltip
                                        className={styles.quotaBar ?? ''}
                                        content={`${label}: ${percent.format(remainingPercent / 100)}`}
                                        triggerElement="span">
                                        <LinearProgress value={remainingPercent} size="standard" color="accent" />
                                    </Tooltip>
                                    {limit.resetAt > 0 ? (
                                        <p className={styles.quotaReset}>
                                            <Tooltip content={new Date(limit.resetAt).toLocaleString(locale)}>
                                                {formatQuotaReset(limit.resetAt, text, locale)}
                                            </Tooltip>
                                        </p>
                                    ) : undefined}
                                </div>
                            );
                        })}
                        {!weeklyLimit ? (
                            <div className={styles.quotaItem}>
                                <div className={styles.quotaLabel}>
                                    <span>{text('weeklyLimit')}</span>
                                    <Tooltip className={styles.quotaUnavailable ?? ''} content={text('weeklyLimitUnavailable')} side="top">
                                        {text('quotaNoData')}
                                    </Tooltip>
                                </div>
                                <span className={styles.quotaEmptyTrack} />
                            </div>
                        ) : undefined}
                    </div>
                    {account.usageLimited ? <p>{text('usageLimited')}</p> : undefined}
                    {account.usageCreditsUnlimited || account.usageCredits !== '' ? (
                        <p>
                            {text('credits')}:{' '}
                            {account.usageCreditsUnlimited
                                ? text('unlimited')
                                : Number.isFinite(Number(account.usageCredits))
                                  ? number.format(Number(account.usageCredits))
                                  : account.usageCredits}
                        </p>
                    ) : undefined}
                    <div className={styles.usageActions}>
                        <Button disabled={panel.busy} onClick={() => void panel.refreshUsage()}>
                            {text('refreshUsage')}
                        </Button>
                    </div>
                </section>
                <section className={styles.card}>
                    <h3 id={`${panel.labelId}-reset-cards`}>{text('resetCards')}</h3>
                    <p>
                        {text('resetAvailable')}:{' '}
                        {account.usageResetCredits === undefined ? text('usageUnavailable') : number.format(account.usageResetCredits)}
                    </p>
                    {account.resetCardsStatus === 'error' ? <p>{text('resetDetailsUnavailable')}</p> : undefined}
                    {account.resetCards.map(card => (
                        <div className={styles.usageRow} key={card.id}>
                            <span>
                                {text('resetCardLabel')} ·{' '}
                                {card.expiresAt ? new Date(card.expiresAt).toLocaleString(locale) : text('expiresUnknown')}
                            </span>
                            <Button
                                disabled={panel.busy || Boolean(panel.pendingReset && panel.pendingReset.creditId !== card.id)}
                                onClick={() => panel.setResetCard(card.id)}>
                                {panel.pendingReset?.creditId === card.id ? text('resetRetry') : text('resetUse')}
                            </Button>
                        </div>
                    ))}
                    {panel.pendingReset && !account.resetCards.some(card => card.id === panel.pendingReset?.creditId) ? (
                        <div className={styles.usageRow}>
                            <span>{text('resetCardLabel')}</span>
                            <Button disabled={panel.busy} onClick={() => panel.setResetCard(panel.pendingReset?.creditId ?? '')}>
                                {text('resetRetry')}
                            </Button>
                        </div>
                    ) : undefined}
                    {panel.resetResult ? <p>{panel.resetResult}</p> : undefined}
                </section>
            </div>
            <footer className={styles.modalFooter} data-testid={TestId.OpenAIHub.ModalFooter}>
                {panel.error ? <p>{panel.error}</p> : undefined}
                <div className={styles.modalActionGroups}>
                    <div className={styles.actionsLeft}>
                        <Button variant="danger" disabled={panel.busy} onClick={() => panel.setDeleteModalOpen(true)}>
                            {text('deleteAccount')}
                        </Button>
                        <Tooltip content={text('renameHint')} triggerElement="span" side="top">
                            <Button disabled={panel.busy} onClick={panel.openRename}>
                                {text('rename')}
                            </Button>
                        </Tooltip>
                    </div>
                    <div className={styles.actionsRight}>
                        <Tooltip content={text('refreshCatalog')} triggerElement="span" side="top">
                            <IconButton variant="neutral" disabled={panel.busy} onClick={() => void panel.refreshCatalog()}>
                                <RefreshIcon />
                            </IconButton>
                        </Tooltip>
                        <Button variant="primary" disabled={panel.busy} onClick={() => void panel.openModels()}>
                            {text('editModels')}
                        </Button>
                    </div>
                </div>
            </footer>
        </section>
    );
    if (panel.modelModalOpen) {
        return (
            <Modal
                key="models"
                open
                onClose={panel.closeModels}
                title={`${text('models')} - ${accountName(account)}`}
                closeLabel={text('close')}
                cardClassName={`${styles.modalCard} ${styles.modelEditor}`}
                footer={
                    <div className={styles.actionsRight} data-testid={TestId.OpenAIHub.ModalFooter}>
                        {panel.error ? <p>{panel.error}</p> : undefined}
                        <Button disabled={panel.busy} onClick={panel.closeModels}>
                            {text('cancel')}
                        </Button>
                        <Button variant="primary" disabled={!panel.canSaveModels} onClick={() => void panel.saveModels()}>
                            {text(panel.busy ? 'working' : 'save')}
                        </Button>
                    </div>
                }>
                <div data-testid={`${TestId.OpenAIHub.ModalScrollBody}-${account.accountLabel}`} className={styles.modelScroll}>
                    <p>{text('modelHint')}</p>
                    <section className={styles.modelList}>
                        <div className={styles.modelHeader}>
                            <span className={`${styles.modelCell} ${styles.modelGripColumn}`} />
                            <span className={`${styles.modelCell} ${styles.modelIdColumn}`}>{text('modelId')}</span>
                            <span className={`${styles.modelCell} ${styles.modelNameColumn}`}>{text('modelName')}</span>
                            <span className={`${styles.modelCell} ${styles.modelEnabledColumn}`}>{text('enabled')}</span>
                        </div>
                        <ul className={styles.modelRows}>
                            {panel.draft.map((model, index) => (
                                <li
                                    className={styles.modelRow}
                                    key={model.id}
                                    onDragOver={event => event.preventDefault()}
                                    onDrop={event => {
                                        event.preventDefault();
                                        const sourceId = event.dataTransfer.getData('text/plain');
                                        panel.moveModel(
                                            panel.draft.findIndex(candidate => candidate.id === sourceId),
                                            index
                                        );
                                    }}>
                                    <div className={`${styles.modelCell} ${styles.modelGripColumn}`}>
                                        <button
                                            type="button"
                                            className={styles.modelGrip}
                                            disabled={panel.busy}
                                            draggable={!panel.busy}
                                            onDragStart={event => {
                                                event.dataTransfer.effectAllowed = 'move';
                                                event.dataTransfer.setData('text/plain', model.id);
                                            }}
                                            onKeyDown={event => {
                                                if (event.key === 'ArrowUp' && index > 0) {
                                                    event.preventDefault();
                                                    panel.moveModel(index, index - 1);
                                                } else if (event.key === 'ArrowDown' && index < panel.draft.length - 1) {
                                                    event.preventDefault();
                                                    panel.moveModel(index, index + 1);
                                                }
                                            }}>
                                            <span />
                                        </button>
                                    </div>
                                    <label
                                        htmlFor={`model-name-${model.id}`}
                                        className={`${styles.modelCell} ${styles.modelIdColumn} ${styles.modelId}`}>
                                        {model.id}
                                    </label>
                                    <div className={`${styles.modelCell} ${styles.modelNameColumn}`}>
                                        <label className={styles.modelNameLabel} htmlFor={`model-name-${model.id}`}>
                                            {text('modelName')}
                                        </label>
                                        <TextField
                                            id={`model-name-${model.id}`}
                                            disabled={panel.busy}
                                            value={model.name}
                                            error={panel.duplicateIds.has(model.id) ? text('duplicateModel') : undefined}
                                            placeholder={model.id}
                                            maxLength={200}
                                            onChange={value => panel.updateModel(index, { name: value })}
                                        />
                                    </div>
                                    <div className={`${styles.modelCell} ${styles.modelEnabledColumn}`}>
                                        <label className={styles.checkLabel} htmlFor={`model-enabled-${model.id}`}>
                                            <Checkbox
                                                id={`model-enabled-${model.id}`}
                                                disabled={panel.busy || panel.lastEnabledId === model.id}
                                                checked={model.enabled}
                                                onChange={checked => panel.updateModel(index, { enabled: checked })}
                                            />
                                            {text('enabled')}
                                        </label>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </section>
                </div>
            </Modal>
        );
    }
    return (
        <Modal
            open
            onClose={onClose}
            title={title}
            closeLabel={text('close')}
            {...(styles.modalCard ? { cardClassName: styles.modalCard } : {})}>
            {settings}
            <Modal
                open={Boolean(panel.resetCard)}
                onClose={() => panel.setResetCard('')}
                title={text('resetConfirmTitle')}
                closeLabel={text('close')}
                {...(styles.modalCard ? { cardClassName: styles.modalCard } : {})}>
                <div className={styles.modalBody}>
                    <p>{text('resetConfirm')}</p>
                    {panel.error ? <p>{panel.error}</p> : undefined}
                </div>
                <div className={styles.modalFooter} data-core-modal-footer>
                    <div className={styles.actionsRight}>
                        <Button disabled={panel.busy} onClick={() => panel.setResetCard('')}>
                            {text('cancel')}
                        </Button>
                        <Button variant="danger" disabled={panel.busy} onClick={() => void panel.confirmReset()}>
                            {text('confirm')}
                        </Button>
                    </div>
                </div>
            </Modal>
            <Modal
                open={panel.deleteModalOpen}
                onClose={() => panel.setDeleteModalOpen(false)}
                title={text('deleteAccount')}
                closeLabel={text('close')}
                {...(styles.modalCard ? { cardClassName: styles.modalCard } : {})}>
                <div className={styles.modalBody}>
                    <p>{text('deleteAccountConfirm')}</p>
                    {panel.error ? <p>{panel.error}</p> : undefined}
                </div>
                <div className={styles.modalFooter} data-core-modal-footer>
                    <div className={styles.actionsRight}>
                        <Button disabled={panel.busy} onClick={() => panel.setDeleteModalOpen(false)}>
                            {text('cancel')}
                        </Button>
                        <Button variant="danger" disabled={panel.busy} onClick={() => void panel.deleteAccount()}>
                            {text('deleteAccount')}
                        </Button>
                    </div>
                </div>
            </Modal>
        </Modal>
    );
}
