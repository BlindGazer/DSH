# [@kalex/dsh-workspace-manager](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-workspace-manager)

[![DSH >=0.4.0-rc.1](https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.1-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](https://github.com/BlindGazer/DSH/blob/main/LICENSE.md)

> [GitHub BlindGazer/DSH](https://github.com/BlindGazer/DSH)

В меню рабочего пространства DSH выберите **Изменить рабочее пространство**, чтобы добавить папки, затем **Права доступа**, чтобы защитить дополнительные папки от записи файловыми инструментами DSH. Из того же меню можно открыть проект в VS Code или создать сессию в отдельном Git worktree, не переключая ветку в основном каталоге. Плагин основан на [keatsyh/dsh-plugin-addir](https://github.com/keatsyh/dsh-plugin-addir).

## Установка

Используйте ссылку ниже, только если последний стабильный релиз GitHub содержит архив `.tgz` этого плагина. В релизе `1.0.0` архива нет; установите плагин из [локальной сборки](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-workspace-manager/docs/Setup.md#из-локальной-копии).

**DSH Desktop:** откройте **Плагины** > **Добавить плагин**, вставьте `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz`, нажмите **Установить**, затем **Включить сейчас**. Если DSH запросит перезапуск, перезапустите приложение. Для локальной сборки вместо ссылки на архив введите в то же поле абсолютный путь к каталогу пакета.

**Терминал:** вместо `web` укажите имя своего профиля CLI. Профилем `desktop` управляет приложение.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz
```

Стек: TypeScript, React, Cordis, Git, Vite и Vitest.

[Примеры в DSH](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-workspace-manager/docs/Examples.md) | [Возможности](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-workspace-manager/docs/Features.md) | [Установка и команды](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-workspace-manager/docs/Setup.md) | [English](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-workspace-manager/docs/README_EN.md)
