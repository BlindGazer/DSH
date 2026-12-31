# [@kalex/dsh-proxy-provider](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-proxy-provider)

[![DSH >=0.4.0-rc.1](https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.1-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![undici 8.14.1](https://img.shields.io/badge/undici-8.14.1-B93868)](https://undici.nodejs.org/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](https://github.com/BlindGazer/DSH/blob/main/LICENSE.md)

> [GitHub BlindGazer/DSH](https://github.com/BlindGazer/DSH)

Плагин DeepSeek Harness (DSH) для подключения провайдеров моделей через прокси. На вкладке **Настройки** плагина можно создать профили HTTP, HTTPS или SOCKS5, проверить соединение и назначить профиль провайдеру. Из раздела **Модели** открывается тот же редактор.

Для обычного запроса плагин ищет маршрут сначала по точному адресу назначения (хост и порт), затем только по имени хоста. Разные порты одного хоста могут использовать разные маршруты. Конфликт возникает, когда у провайдеров совпадает ключ адреса, но различаются настройки подключения.

## Исключение для OpenAI Hub

[OpenAI Hub](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-openai-hub) работает и без этого плагина. Чтобы направить запросы Hub через прокси, назначьте профиль в строке **OpenAI Hub** (`openai-hub`). Без этой привязки Proxy не назначает прокси для Hub, даже если у другого провайдера есть маршрут к тому же хосту. Если назначенный прокси недоступен, Proxy не повторяет запрос напрямую. Привязка Hub не создаёт доменных маршрутов и не меняет сетевые настройки браузера.

## Установка

Используйте ссылку ниже, только если последний стабильный релиз GitHub содержит архив `.tgz` этого плагина. В релизе `1.0.0` архива нет; установите плагин из [локальной сборки](https://github.com/BlindGazer/DSH/blob/main/packages/dsh-proxy-provider/docs/Setup.md#из-локальной-копии).

**DSH Desktop:** откройте **Плагины** > **Добавить плагин**, вставьте `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz`, затем нажмите **Установить** > **Включить сейчас**. Если DSH попросит, перезапустите приложение. Для локальной сборки вместо ссылки на архив введите в то же поле абсолютный путь к каталогу пакета.

**Терминал:** вместо `web` укажите имя своего профиля CLI. Профилем `desktop` управляет приложение.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz
```

Стек: TypeScript, React, Cordis, undici, Vite и Vitest.

[Примеры в DSH](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-proxy-provider/docs/Examples.md) | [Возможности](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-proxy-provider/docs/Features.md) | [Установка и команды](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-proxy-provider/docs/Setup.md) | [Безопасность](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-proxy-provider/docs/Security.md) | [English](https://github.com/BlindGazer/DSH/tree/main/packages/dsh-proxy-provider/docs/README_EN.md)
