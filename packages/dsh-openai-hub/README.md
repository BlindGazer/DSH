# [@kalex/dsh-openai-hub](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-openai-hub)

[![DSH >=0.3.0-rc.5](https://img.shields.io/badge/DSH-%3E%3D0.3.0--rc.5-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![CLI: Node.js ^24.22.3 или >=26.13.1](https://img.shields.io/badge/CLI_Node.js-%5E24.22.3_%7C%7C_%3E%3D26.13.1-147D73)](https://nodejs.org/) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license MIT](https://img.shields.io/badge/license-MIT-568814)](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-openai-hub/LICENSE)

> [GitHub BlindGazer/DSH](https://github.com/BlindGazer/DSH)

Плагин DeepSeek Harness (DSH) для входа в аккаунты ChatGPT и использования доступных им моделей OpenAI Codex без ключа OpenAI Platform API. Модели всех аккаунтов собраны в группе `OpenAI Hub`; настройки и лимиты ведутся отдельно для каждого аккаунта. Основан на [gooosie/dsh-openai-codex-auth](https://github.com/gooosie/dsh-openai-codex-auth).

## Прокси для запросов OpenAI Hub

В совместимом прокси-плагине, например [DSH Proxy Provider](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-proxy-provider), выберите нужный профиль прокси только в строке **OpenAI Hub** (`openai-hub`). Это общий маршрут всех аккаунтов, а не имя профиля прокси или [идентификатор поставщика в настройках аккаунта](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-openai-hub/docs/Features.md#аккаунты-и-вход). Назначать тот же профиль строкам `openai` и `openai-codex` не нужно.

Hub помечает свои серверные запросы идентификатором `openai-hub`: это касается входа, обмена и обновления токенов, получения каталога и квот, сброса лимитов и запросов к моделям. DSH Proxy Provider использует только привязку `openai-hub`. Без привязки запрос идет по обычному сетевому пути Host, а не через доменную привязку другого провайдера. Если назначенный прокси недоступен, прямого повтора нет. Сам Hub не читает настройки прокси и не требует установки прокси-плагина. Страница подтверждения на компьютере или телефоне использует сетевые настройки браузера.

## Установка

Используйте ссылку ниже, только если последний стабильный релиз GitHub содержит архив `.tgz` этого плагина. В релизе `1.0.0` архива нет; установите плагин из [локальной сборки](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-openai-hub/docs/Setup.md#из-локальной-копии).

**DSH Desktop:** откройте **Плагины** > **Добавить плагин**, вставьте `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-openai-hub.tgz`, нажмите **Установить**, затем **Включить сейчас**. Если DSH попросит перезапуск, перезапустите приложение. Для собранного локального пакета введите абсолютный путь в то же поле вместо ссылки на архив. См. [общую инструкцию для Desktop](https://github.com/BlindGazer/DSH/blob/main/README.md#dsh-desktop).

**Терминал:** вместо `web` укажите имя своего профиля CLI. Профилем `desktop` управляет приложение.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-openai-hub.tgz
```

Стек: TypeScript, React, Cordis, pi-ai, Vite и Vitest.

[Примеры в DSH](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-openai-hub/docs/Examples.md) | [Возможности](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-openai-hub/docs/Features.md) | [Установка и проверка](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-openai-hub/docs/Setup.md) | [Безопасность](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-openai-hub/docs/Security.md) | [English](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-openai-hub/docs/README_EN.md)
