# [@kalex/dsh-logger](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-logger)

[![DSH >=0.4.0-rc.1](https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.1-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](https://github.com/BlindGazer/DSH/blob/main/LICENSE.md)

> [GitHub BlindGazer/DSH](https://github.com/BlindGazer/DSH)

Плагин DeepSeek Harness (DSH), который пишет журналы подключённых пакетов в файлы JSONL. В имени файла `/` заменяется на `-`, поэтому два пакета могут писать в один файл: для `@scope-a/b` и `@scope/a-b` это `@scope-a-b.jsonl`. Каталог, уровень записи и лимит размера задаются на странице **Плагины** > **Логи плагинов** > **Настройки**. По умолчанию запись выключена.

## Установка

Используйте ссылку ниже, только если последний стабильный релиз GitHub содержит архив `.tgz` этого плагина. В релизе `1.0.0` архива нет; установите плагин из [локальной сборки](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-logger/docs/Setup.md#из-локальной-копии).

**DSH Desktop:** откройте **Плагины**, нажмите **Добавить плагин** и введите источник `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-logger.tgz` или абсолютный путь к каталогу локальной сборки в то же поле. Нажмите **Установить**, затем **Включить сейчас**. Если DSH попросит перезапуск, перезапустите приложение. Запись включается отдельно в [настройках DSH logger](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-logger/docs/Examples.md).

**Терминал:** вместо `web` укажите имя своего профиля CLI. Профилем `desktop` управляет приложение.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-logger.tgz
```

Стек: TypeScript, Cordis, React, Vite и Vitest. Для подключения своего пакета используйте `@kalex/dsh-logger-core`.

[Установка](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-logger/docs/Setup.md) | [Возможности](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-logger/docs/Features.md) | [Пример настройки](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-logger/docs/Examples.md) | [Безопасность](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-logger/docs/Security.md) | [English](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-logger/docs/README_EN.md)
