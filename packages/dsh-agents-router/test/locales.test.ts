import { assert, test } from 'vitest';

import { locales } from '../src/shared/constants/localizations/RouterUiLocalization.ts';

test('instruction redirection hint explains root-file and directory scope in both locales', () => {
    assert.match(locales.en.instructionRedirectionHint, /workspace\/agents in relative mode and the configured folder in absolute mode/);
    assert.match(locales.en.instructionRedirectionHint, /keep the path inside that directory/);
    assert.match(
        locales.ru.instructionRedirectionHint,
        /workspace\/agents в относительном режиме и в настроенную папку в абсолютном режиме/
    );
    assert.match(locales.ru.instructionRedirectionHint, /сохраняют путь внутри каталога/);
});

test('isolation settings explain why changing modes requires a new session', () => {
    assert.match(locales.en.instructionRedirectionHint, /start a new session.*previously loaded instructions/i);
    assert.match(locales.ru.instructionRedirectionHint, /создайте новую сессию.*ранее загруженные инструкции/i);
});

test('Router global settings labels are translated in both supported locales', () => {
    assert.equal(locales.en.settingsAction, 'Settings');
    assert.equal(locales.en.theme, 'Theme');
    assert.equal(locales.ru.settingsAction, 'Настройки');
    assert.equal(locales.ru.theme, 'Тема оформления');
});
