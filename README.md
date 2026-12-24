# Плагины и библиотеки для DeepSeek Harness

[![DSH >=0.3.0-rc.5](https://img.shields.io/badge/DSH-%3E%3D0.3.0--rc.5-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](https://github.com/BlindGazer/DSH/blob/main/LICENSE.md)

[English](https://github.com/BlindGazer/DSH/blob/main/docs/README_EN.md)

Для установки плагинов требуется DeepSeek Harness (DSH) `0.3.0-rc.5` или новее.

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
2. Обновите DSH до `0.3.0-rc.5` или новее. Если остаётесь на старом DSH, используйте прежние совместимые выпуски, а не `latest`. Не отключайте проверку версии.
3. Установите совместимые архивы в тот же профиль через CLI или запустите Web либо Desktop и откройте **Плагины**. При повторной установке по прежней ссылке или пути DSH может сообщить `already-installed`. Укажите ссылку на архив конкретного выпуска или другой путь к новому архиву. Перезапуск сам по себе пакет не обновляет.
4. Перезапустите DSH. На странице **Плагины** проверьте версии и состояние плагинов. В карточках плагинов сверьте настройки Workspace Manager и общие настройки Agents Router. Для проверки правил проекта откройте его сессию и выберите **Маршрутизатор** > **Лог и Проект** > **Настройки текущего проекта**. Для DSH logger откройте **Настройки** > **DSH logger**, для Proxy Provider и OpenAI Hub - **Настройки** > **Модели**.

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

Для Agents Router первая ссылка ведёт на последний стабильный выпуск (`latest`), вторая - на конкретный стабильный выпуск (`1.1.2`), третья - на последнюю опубликованную предварительную сборку для PR (`pr-8`). Номера выпуска и PR приведены для примера. `latest` не включает предварительные сборки и не обновляет установленный плагин автоматически.

```text
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/download/1.1.2/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/download/pr-8/dsh-agents-router.tgz
```

Скопируйте ссылку на архив из раздела **Assets** нужного выпуска и вставьте её в **Название или адрес пакета**. После успешной проверки PR ссылку также можно найти в отдельном процессе [Публикация Pre-release](https://github.com/BlindGazer/DSH/actions/workflows/pr-preview.yml). Откройте журнал задания **Публикация проверенных архивов PR**.

Адрес архива зависит от номера PR и имени плагина. При смене версии с `1.1.3-pr.8.42.1` на `1.1.3-pr.8.42.2` он остаётся прежним. После установки сверьте версию на странице **Плагины** с версией в названии предварительного выпуска.

Во время замены архива ссылка может временно не работать. После закрытия PR или смены целевой ветки с `main` на другую автоматическая очистка удаляет предварительный выпуск.

Библиотеки доступны в разделе **Assets** стабильного выпуска. Их подключают к проекту, а не устанавливают в DSH.

Подробнее: [версионирование и выпуск пакетов](docs/Versioning.md).

## Разработка

Для сборки используйте Node.js `26.x` и pnpm `12.x`, как в CI. Для запуска DSH через CLI нужна Node.js `^24.22.3 || >=26.13.1`. В Desktop среда уже есть.

Запускайте команды из корня репозитория:

| Команда                   | Назначение                                                  |
| ------------------------- | ----------------------------------------------------------- |
| `pnpm install`            | Установить зависимости.                                     |
| `pnpm build`              | Собрать пакеты.                                             |
| `pnpm demo-core`          | Запустить демо Core (порт по умолчанию: 5180).              |
| `pnpm demo-agents-router` | Запустить демо Agents Router (порт по умолчанию: 5181).     |
| `pnpm demo-openai-hub`    | Запустить демо OpenAI Hub (порт по умолчанию: 5182).        |
| `pnpm test`               | Запустить тесты.                                            |
| `pnpm test:watch`         | Перезапускать тесты при изменениях.                         |
| `pnpm typecheck`          | Проверить типы.                                             |
| `pnpm check`              | Проверить типы, кодировку и правила линтера.                |
| `pnpm fix`                | Отформатировать код и применить автоматические исправления. |
| `pnpm verify`             | Проверить состав и структуру файлов для выпуска.            |

Внутри репозитория пакеты используют TypeScript-исходники. Только библиотеки `dsh-core` и `dsh-logger-core` публикуют декларации `.d.ts` для внешних проектов. Плагины устанавливаются в DSH, а не импортируются как библиотеки.

README каждого пакета ведёт к инструкциям и примерам на русском и английском. См. [правила оформления документации](https://github.com/BlindGazer/DSH/blob/main/docs/DOCUMENTATION_SPEC.md).
