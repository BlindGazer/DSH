# Установка и команды

Требуется DSH `>=0.3.0-rc.1`. Перед обновлением проверьте [требования CLI и порядок обновления](../../../README.md#обновление-и-откат). После включения откройте **Настройки** > **Модели** и выберите провайдера.

## Из релиза GitHub

Используйте ссылку ниже, только если последний стабильный релиз GitHub содержит архив `.tgz` этого плагина. В релизе `1.0.0` архива нет; установите плагин из [локальной сборки](#из-локальной-копии).

В DSH Desktop откройте **Плагины** > **Добавить плагин**, вставьте `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz`, затем нажмите **Установить** > **Включить сейчас**. Если DSH попросит, перезапустите приложение. Общие шаги установки описаны в [README репозитория](../../../README.md).

Для отдельного CLI-профиля (например, `web`):

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz
```

## Из локальной копии

Из корня репозитория установите зависимости и соберите пакет:

```powershell
pnpm install
pnpm --filter @kalex/dsh-proxy-provider build
```

В DSH Desktop откройте **Плагины** > **Добавить плагин**, в то же поле источника введите путь к собранному пакету, например `C:/git/DSH/packages/dsh-proxy-provider`, и нажмите **Установить** > **Включить сейчас**. Если DSH попросит, перезапустите приложение.

Для отдельного CLI-профиля:

```powershell
dsh plugin --profile web add C:/git/DSH/packages/dsh-proxy-provider
```

## Команды пакета

Из каталога пакета: `pnpm run build` собирает Host и Client, `pnpm run build:host` и `pnpm run build:client` собирают их по отдельности. `pnpm run test` запускает тесты, `pnpm run test:watch` следит за изменениями, `pnpm run verify` проверяет артефакты. `pnpm run check` выполняет сборку, тесты и проверку артефактов.
