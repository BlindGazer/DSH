# Плагины и библиотеки для DeepSeek Harness

[![DSH >=0.4.0-rc.1](https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.1-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](https://github.com/BlindGazer/DSH/blob/main/LICENSE.md)

[English](https://github.com/BlindGazer/DSH/blob/main/docs/README_EN.md)

Для установки плагинов требуется DeepSeek Harness (DSH) `0.4.0-rc.1` или новее.

## Пакеты

| Пакет                                                                                                                | Что делает                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [@kalex/dsh-agents-router](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-agents-router/README.md)         | Выбирает правила проекта по путям и настроенным условиям. Навыки доступны для вызова через DSH; ключевые слова служат подсказками.                                                |
| [@kalex/dsh-proxy-provider](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-proxy-provider/README.md)       | Настраивает HTTP-, HTTPS- или SOCKS5-прокси отдельно для каждого провайдера моделей и проверяет соединение.                                     |
| [@kalex/dsh-workspace-manager](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-workspace-manager/README.md) | Подключает дополнительные каталоги к рабочей области, в том числе в режиме только для чтения. Создаёт, открывает и удаляет рабочие деревья Git. |
| [@kalex/dsh-openai-hub](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-openai-hub/README.md)               | Подключает аккаунты ChatGPT для доступа к моделям Codex, настраивает список моделей и показывает лимиты аккаунтов.                              |
| [@kalex/dsh-logger](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-logger/README.md)                       | Настраивает и собирает логи плагинов, подключённых через `dsh-logger-core`.                                                                     |
| [@kalex/dsh-core](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-core/README.md)                           | Библиотека компонентов React, тем и средств локализации.                                                                                        |
| [@kalex/dsh-logger-core](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-logger-core/README.md)             | Библиотека типов и адаптеров для логирования.                                                                                                   |

## Установка

### Обновление и откат

Если задаёте `DSH_HOME` впервые, укажите абсолютный путь. При обновлении сохраните прежнее значение. Если оно равно `~` или начинается с `~/` либо `~\`, сохраните и прежний каталог запуска DSH: Workspace Manager, Proxy Provider и Agents Router могут искать данные относительно него. Перед сменой пути сделайте резервные копии данных из обоих расположений. Перед записью проверьте подключения только для чтения.

Если прокси требует авторизации, до остановки DSH сделайте [зашифрованный экспорт с учётными данными](packages/dsh-proxy-provider/docs/Examples.md). Ключ шифрования хранится [отдельно от профиля](packages/dsh-proxy-provider/docs/Security.md). Без него копия настроек не восстановит логин и пароль.

1. Остановите DSH. Сохраните резервную копию профиля и данных плагинов, запишите версии DSH и пакетов. Для CLI нужна Node.js `^24.22.3 || >=26.13.1`. В Desktop она уже есть.
2. Обновите DSH до `0.4.0-rc.1` или новее. Если остаётесь на старом DSH, используйте прежние совместимые выпуски, а не `latest`. Не отключайте проверку версии.
3. Установите совместимые архивы в тот же профиль через CLI или запустите Web либо Desktop и откройте **Плагины**. При повторной установке по прежней ссылке или пути DSH может сообщить `already-installed`. Укажите ссылку на архив конкретного выпуска или другой путь к новому архиву. Перезапуск сам по себе пакет не обновляет.
4. Перезапустите DSH. На странице **Плагины** проверьте версии и состояние плагинов. В карточках плагинов сверьте настройки Workspace Manager, Proxy Provider, Logger и общие настройки Agents Router. Для проверки правил проекта откройте его сессию и выберите **Маршрутизатор** > **Лог и Проект** > **Настройки текущего проекта**. В разделе **Настройки** > **Модели** проверьте OpenAI Hub и выбор прокси. Настройки Logger доступны только на странице плагина.

Для отката остановите DSH и восстановите прежние версии DSH и плагинов вместе с исходной копией профиля и данных. Не открывайте обновлённое хранилище старым DSH без подтверждения обратной совместимости.

### DSH Desktop

В DSH Desktop откройте **Плагины** > **Добавить плагин**. В поле **Название или адрес пакета** вставьте ссылку на архив нужного плагина.

Ссылки `latest` ведут на [последний стабильный выпуск](https://github.com/BlindGazer/DSH/releases/latest), а не на текущую ветку. Перед установкой проверьте его совместимость с вашей версией DSH.

![Добавление плагина в DSH Desktop](https://github.com/user-attachments/assets/fe3f5650-f18e-43dc-a613-dc05d3b38c5a)

```text
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-openai-hub.tgz
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-logger.tgz
```

Нажмите **Установить**. После завершения установки нажмите **Включить сейчас**. Если DSH запросит перезапуск для применения изменений, перезапустите приложение.

Для установки из локальной копии сначала выполните `pnpm install` и `pnpm build` из корня репозитория. В то же поле **Название или адрес пакета** введите абсолютный путь к каталогу пакета вместо ссылки на архив, например `C:\git\DSH\packages\dsh-proxy-provider`. Нажмите **Установить**, затем **Включить сейчас**. Если DSH запросит перезапуск, перезапустите приложение.

При установке из каталога плагин сохраняет техническую версию из `package.json`. Она может совпадать с номером выпуска, даже если код отличается. Чтобы указать, какую сборку вы проверяли, запишите SHA коммита и отметьте изменения, не вошедшие в коммит.

### CLI

Для отдельного профиля, которым управляет CLI, используйте `dsh plugin`. В примере `web` - имя профиля:

```powershell
dsh plugin --profile web add 'https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz'
```

Профиль `desktop` управляется приложением: не передавайте его в `dsh plugin`.

### Версии из GitHub

Первые две ссылки показывают, как установить Agents Router из последнего стабильного выпуска (`latest`) или из конкретного выпуска (`1.1.2`). Следующие две - примеры предварительных сборок Agents Router и OpenAI Hub из ветки `feature/DSH-0.4.0`. Проверьте наличие нужного архива в **Assets**. `latest` не включает предварительные сборки и не обновляет установленный плагин автоматически.

```text
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/download/1.1.2/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-openai-hub.tgz
```

Скопируйте ссылку на архив из **Assets** и вставьте её в **Название или адрес пакета**. Для предварительной сборки дождитесь успешной публикации в [GitHub Releases](https://github.com/BlindGazer/DSH/releases): не каждая проверка приводит к выпуску.

Тег `dsh-0.4.0` берётся из имени ветки. При новом коммите адрес и версия, например `1.1.3-dsh-0.4.0`, могут остаться прежними. Сверьте коммит тега на GitHub перед загрузкой и версию на странице **Плагины** после установки. Во время замены архив может быть временно недоступен.

Библиотеки доступны в разделе **Assets** стабильного выпуска. Их подключают к проекту, а не устанавливают в DSH.

## Разработка

[Жизненный цикл проекта](docs/Lifecycle.md): выбор ветки, проверки, макеты GitHub Actions, публикация и очистка. В [руководстве по версиям](docs/Versioning.md) описаны подготовка пакетов, заметки и восстановление после сбоя.

Ошибки и идеи для будущих изменений добавляйте в [беклог проекта](openspec/backlog/README.md).

Для сборки используйте Node.js `26.x` и pnpm `12.x`, как в CI. Для запуска DSH через CLI нужна Node.js `^24.22.3 || >=26.13.1`. В Desktop среда уже есть.

Запускайте команды из корня репозитория:

| Команда                   | Назначение                                                  |
| ------------------------- | ----------------------------------------------------------- |
| `pnpm install`            | Установить зависимости.                                     |
| `pnpm build`              | Собрать пакеты.                                             |
| `pnpm demo-core`          | Запустить демо Core (порт по умолчанию: 5180).              |
| `pnpm demo-agents-router` | Запустить демо Agents Router (порт по умолчанию: 5181).     |
| `pnpm demo-openai-hub`    | Запустить демо OpenAI Hub (порт по умолчанию: 5182).        |
| `pnpm demo-proxy-provider` | Запустить демо Proxy Provider (порт по умолчанию: 5183). |
| `pnpm demo-logger` | Запустить демо Logger (порт по умолчанию: 5184). |
| `pnpm demo-workspace-manager` | Запустить демо Workspace Manager (порт по умолчанию: 5185). |
| `pnpm test`               | Запустить тесты.                                            |
| `pnpm test:watch`         | Перезапускать тесты при изменениях.                         |
| `pnpm typecheck`          | Проверить типы.                                             |
| `pnpm check`              | Проверить типы, кодировку и правила линтера.                |
| `pnpm fix`                | Отформатировать код и применить автоматические исправления. |
| `pnpm verify`             | Проверить состав и структуру файлов для выпуска.            |
| `pnpm verify:code-sharing` | Проверить общие модули и зависимости в сборках пакетов. |

Демо предназначены для локальной проверки. Локально `pnpm check` и `pnpm test` включают демо, а в CI проверяют только код проекта и его тесты. Для сборки пакетов демо не нужны.

Внутри репозитория пакеты используют TypeScript-исходники. Только библиотеки `dsh-core` и `dsh-logger-core` публикуют декларации `.d.ts` для внешних проектов. Плагины устанавливаются в DSH, а не импортируются как библиотеки.

README каждого пакета ведёт к инструкциям и примерам на русском и английском. См. [правила оформления документации](https://github.com/BlindGazer/DSH/blob/main/docs/DOCUMENTATION_SPEC.md).
