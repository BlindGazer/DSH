import { PluginSettingsAction, PluginSettingsView } from '../../src/client/features/global-settings/PluginSettings.tsx';
import { PACKAGE_ID } from '../../src/shared/constants/constants.ts';
import styles from './demo.module.scss';
import { mode } from './options.ts';
import { translate } from './translate.ts';

export function SettingsDemo() {
    return (
        <div className={styles.settings}>
            {mode === 'config' ? (
                <section data-slot="plugins.bundle.config">
                    <PluginSettingsView t={translate} />
                </section>
            ) : (
                <section data-slot="plugins.detail.actions">
                    <PluginSettingsAction t={translate} subject={{ pkg: { name: PACKAGE_ID } }} />
                </section>
            )}
        </div>
    );
}
