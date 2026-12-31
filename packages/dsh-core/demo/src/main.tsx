/// <reference types="vite/client" />
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
    Button,
    Checkbox,
    CircularProgress,
    CodeDisclosure,
    CollectionAddButton,
    CoreLocalization,
    type DshLocaleCode,
    ensureCoreStyles,
    IconButton,
    InfoIcon,
    LinearProgress,
    listDshThemes,
    Modal,
    OutlineSettingsIcon,
    Popover,
    ProgressBar,
    RadioCardGroup,
    SettingsIcon,
    Skeleton,
    Spinner,
    SwitchControl,
    Tabs,
    TextField,
    ThemedSelect,
    Tooltip,
    useEffectiveTheme
} from '../../src/index.ts';
import dshGithubStyles from './dsh-github-styles.css?inline';
import { galleryCopy } from './galleryCopy.ts';
import { NotificationDemo } from './NotificationDemo.tsx';
import notificationStyles from './notificationDemo.module.scss';
import { demoCopy } from './notificationSamples.ts';
import galleryStyles from './style.module.css';

export function ComponentGallery() {
    const [dark, setDark] = useState(false);
    const [locale, setLocale] = useState<DshLocaleCode>('ru');
    const changeLanguage = () => setLocale(locale === 'ru' ? 'en' : 'ru');
    const copy = demoCopy[locale];
    const labels = galleryCopy[locale];
    const { tabs, options, radioOptions } = labels;
    const theme = useEffectiveTheme(dark ? 'dark' : 'light');
    const [checked, setChecked] = useState(true);
    const [selected, setSelected] = useState('one');
    const [tab, setTab] = useState('components');
    const [modalOpen, setModalOpen] = useState(false);
    const [radio, setRadio] = useState('alpha');
    const [draft, setDraft] = useState('');

    useEffect(() => {
        document.body.toggleAttribute('data-ds-dark-theme', dark);
        document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
        return () => {
            document.body.removeAttribute('data-ds-dark-theme');
            document.documentElement.style.removeProperty('color-scheme');
        };
    }, [dark]);

    return (
        <main className={`dsh-core-root ${galleryStyles.gallery}`} data-theme={theme} lang={locale}>
            <header className="gallery-header">
                <div>
                    <p className="eyebrow">@kalex/dsh-core</p>
                    <h1>{copy.gallery}</h1>
                    <p>{copy.galleryDescription}</p>
                </div>
                <div className="row">
                    <Button onClick={changeLanguage}>{copy.language}</Button>
                    <Button onClick={() => setDark(!dark)}>{dark ? copy.light : copy.dark}</Button>
                </div>
            </header>
            <div className="gallery-summary">
                {listDshThemes().length} {copy.themeCount}
            </div>
            <NotificationDemo locale={locale} theme={theme} onChangeLanguage={changeLanguage} />
            <Tabs items={tabs} activeValue={tab} onChange={setTab} />
            <section className="gallery-grid">
                {tab === 'components' ? (
                    <>
                        <article className="sample">
                            <h2>CollectionAddButton</h2>
                            <CollectionAddButton onClick={() => setModalOpen(true)}>{labels.addItem}</CollectionAddButton>
                            <CodeDisclosure label={labels.code} code={`<CollectionAddButton>${labels.addItem}</CollectionAddButton>`} />
                        </article>
                        <article className="sample">
                            <h2>Button</h2>
                            <div className="row">
                                <Button variant="primary" size="standard">
                                    {labels.primary}
                                </Button>
                                <Button variant="primary" size="small">
                                    {labels.compact}
                                </Button>
                            </div>
                            <CodeDisclosure
                                label={labels.code}
                                code={`<Button variant="primary" size="standard">${labels.primary}</Button>\n<Button variant="primary" size="small">${labels.compact}</Button>`}
                            />
                            <h2>IconButton</h2>
                            <div className="row">
                                <IconButton size="standard" tooltip={labels.info}>
                                    <InfoIcon />
                                </IconButton>
                                <IconButton size="small" tooltip={labels.info}>
                                    <InfoIcon />
                                </IconButton>
                                <IconButton size="standard" tooltip={labels.settings}>
                                    <SettingsIcon />
                                </IconButton>
                                <IconButton size="standard" tooltip={labels.outlineSettings}>
                                    <OutlineSettingsIcon />
                                </IconButton>
                            </div>
                            <CodeDisclosure
                                label={labels.code}
                                code={`<IconButton size="standard" tooltip="${labels.info}"><InfoIcon /></IconButton>\n<IconButton size="small" tooltip="${labels.info}"><InfoIcon /></IconButton>\n<IconButton tooltip="${labels.settings}"><SettingsIcon /></IconButton>\n<IconButton tooltip="${labels.outlineSettings}"><OutlineSettingsIcon /></IconButton>`}
                            />
                        </article>
                        <article className="sample">
                            <h2>TextField</h2>
                            <CodeDisclosure
                                label={labels.code}
                                code={`<TextField size="standard" value="${labels.standard}" onChange={setValue} />\n<TextField size="small" value="${labels.small}" onChange={setValue} />`}
                            />
                            <h2>ThemedSelect</h2>
                            <CodeDisclosure
                                label={labels.code}
                                code={
                                    '<ThemedSelect size="standard" options={options} value={value} onChange={setValue} />\n<ThemedSelect size="small" options={options} value={value} onChange={setValue} />'
                                }
                            />
                            <div className="stack">
                                <TextField size="standard" value={labels.standard} onChange={() => undefined} />
                                <TextField size="small" value={labels.small} onChange={() => undefined} />
                                <ThemedSelect size="standard" options={options} value={selected} onChange={setSelected} />
                                <ThemedSelect size="small" options={options} value={selected} onChange={setSelected} />
                                <label className="field-label" htmlFor="demo-name">
                                    {labels.name}
                                </label>
                                <TextField id="demo-name" value={labels.sample} onChange={() => undefined} />
                                <ThemedSelect options={options} value={selected} onChange={setSelected} />
                            </div>
                        </article>
                        <article className="sample">
                            <h2>Checkbox</h2>
                            <div className="row">
                                <Checkbox checked={checked} onChange={setChecked} />
                            </div>
                            <CodeDisclosure label={labels.code} code={'<Checkbox checked={checked} onChange={setChecked} />'} />
                            <h2>SwitchControl</h2>
                            <div className="row">
                                <SwitchControl checked={checked} onChange={setChecked} />
                            </div>
                            <CodeDisclosure label={labels.code} code={'<SwitchControl checked={enabled} onChange={setEnabled} />'} />
                            <h2>RadioCardGroup</h2>
                            <div className="row">
                                <RadioCardGroup
                                    name="demo-choice"
                                    label={labels.choose}
                                    value={radio}
                                    onChange={setRadio}
                                    options={radioOptions}
                                />
                            </div>
                            <CodeDisclosure
                                label={labels.code}
                                code={`<RadioCardGroup name="choice" label="${labels.choose}" options={options} />`}
                            />
                            <div className="row">
                                <Checkbox checked={checked} onChange={setChecked} />
                                <SwitchControl checked={checked} onChange={setChecked} />
                                <RadioCardGroup
                                    name="demo-choice"
                                    label={labels.choose}
                                    value={radio}
                                    onChange={setRadio}
                                    options={radioOptions}
                                />
                            </div>
                        </article>
                        <article className="sample">
                            <h2>Tooltip</h2>
                            <CodeDisclosure
                                label={labels.code}
                                code={`<Button tooltip="${labels.tooltip}">${labels.hover}</Button>\n<Tooltip content="${labels.longTooltip}"><InfoIcon /></Tooltip>`}
                            />
                            <h2>Popover</h2>
                            <CodeDisclosure
                                label={labels.code}
                                code={`<Popover triggerElement="span" content="${labels.popover}">\n  <Button>${labels.open}</Button>\n</Popover>`}
                            />
                            <div className="row">
                                <Button tooltip={labels.tooltip}>{labels.hover}</Button>
                                <Tooltip content={labels.longTooltip}>
                                    <InfoIcon />
                                </Tooltip>
                                <Popover content={labels.popover} triggerElement="span">
                                    <Button variant="secondary">Popover</Button>
                                </Popover>
                                <Button onClick={() => setModalOpen(true)}>{labels.open}</Button>
                            </div>
                        </article>
                        <article className="sample">
                            <h2>Spinner</h2>
                            <CodeDisclosure label={labels.code} code={'<Spinner size="standard" />\n<Spinner size="small" />'} />
                            <h2>ProgressBar</h2>
                            <CodeDisclosure label={labels.code} code={'<ProgressBar />'} />
                            <h2>{labels.progress}</h2>
                            <CodeDisclosure
                                label={labels.code}
                                code={
                                    '<CircularProgress value={64} size="standard" />\n<CircularProgress value={64} size="small" />\n<LinearProgress value={64} size="standard" />\n<LinearProgress value={64} size="small" />'
                                }
                            />
                            <div className="stack">
                                <div className="row">
                                    <Spinner />
                                    <CircularProgress value={64} />
                                    <LinearProgress value={64} />
                                    <ProgressBar />
                                </div>
                                <Skeleton height={14} />
                            </div>
                        </article>
                    </>
                ) : (
                    <>
                        <article className="sample">
                            <h2>{labels.disabled}</h2>
                            <div className="row">
                                <Button disabled>{labels.button}</Button>
                                <Checkbox checked={false} onChange={() => undefined} disabled />
                                <SwitchControl checked={false} onChange={() => undefined} disabled />
                                <ThemedSelect options={options} value={selected} onChange={setSelected} disabled />
                                <TextField value={labels.unavailable} onChange={() => undefined} disabled />
                            </div>
                        </article>
                        <article className="sample">
                            <h2>{labels.actions}</h2>
                            <div className="row">
                                <Button variant="primary">{CoreLocalization[locale].Save}</Button>
                                <Button variant="danger">{labels.remove}</Button>
                            </div>
                        </article>
                    </>
                )}
            </section>
            <label className={notificationStyles.composer} htmlFor="core-demo-message">
                {copy.composer}
                <TextField id="core-demo-message" value={draft} onChange={setDraft} />
            </label>
            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title={labels.modalTitle}
                closeLabel={CoreLocalization[locale].Close}>
                <p className="modal-copy">{labels.modalText}</p>
            </Modal>
        </main>
    );
}

const root = document.getElementById('root');
if (root) {
    ensureCoreStyles('kalex-dsh-core-demo-styles', dshGithubStyles);
    createRoot(root).render(
        <StrictMode>
            <ComponentGallery />
        </StrictMode>
    );
}
