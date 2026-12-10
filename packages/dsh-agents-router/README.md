# [@kalex/dsh-agents-router](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-agents-router)

[![DSH >=0.2.2-rc.5](https://img.shields.io/badge/DSH-%3E%3D0.2.2--rc.5-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React 18 / 19](https://img.shields.io/badge/React-18_%2F_19-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](https://github.com/BlindGazer/DSH/blob/main/LICENSE.md)

Плагин DeepSeek Harness подключает правила проекта по путям и предоставляет проектные навыки для вызова через DSH. Например, правила для React можно привязать к файлам из `src/front/`.

## Установка

Используйте ссылку ниже, только если последний стабильный релиз GitHub содержит архив `.tgz` этого плагина. В релизе `1.0.0` архива нет; установите плагин из [локальной сборки](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-agents-router/docs/Setup.md#из-локальной-копии).

**DSH Desktop:** откройте **Плагины** > **Добавить плагин**. Введите `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz` или укажите в том же поле абсолютный путь к каталогу `packages/dsh-agents-router` в собранной локальной копии. Нажмите **Установить**, затем **Включить сейчас**. Если DSH запросит перезапуск для активации, перезапустите приложение.

**Терминал:** вместо `web` укажите имя своего профиля CLI. Профилем `desktop` управляет приложение.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz
```

- [Установка и команды](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-agents-router/docs/Setup.md)
- [Настройки и маршрутизация](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-agents-router/docs/Features.md)
- [Примеры в DSH](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-agents-router/docs/Examples.md)
- [English](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-agents-router/docs/README_EN.md)
