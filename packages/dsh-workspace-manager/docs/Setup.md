# Установка и команды

Требуется DSH `>=0.4.0-rc.1`. Перед обновлением проверьте [требования CLI](../../../README.md#обновление-и-откат) и [сохраните данные до первого запуска 0.4](Migration.md). После включения откройте **Плагины** и выберите карточку Workspace Manager. Для операций с worktree на машине DSH Host нужен Git и репозиторий с хотя бы одним коммитом.

## Из релиза GitHub

Используйте ссылку ниже, только если последний стабильный релиз GitHub содержит архив `.tgz` этого плагина. В релизе `1.0.0` архива нет; установите плагин из [локальной сборки](#из-локальной-копии).

**DSH Desktop:** откройте **Плагины** > **Добавить плагин**, вставьте `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz`, нажмите **Установить**, затем **Включить сейчас**. Если приложение попросит перезапустить DSH, сделайте это. См. также [общие инструкции](../../../README.md#установка).

**Отдельный CLI-профиль** (например, `web`):

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz
```

## Из локальной копии

Из корня репозитория установите зависимости и соберите пакет:

```powershell
pnpm install
pnpm --filter @kalex/dsh-workspace-manager build
```

**DSH Desktop:** повторите шаги выше, но в то же поле вставьте абсолютный путь к каталогу собранного пакета, например `C:/git/DSH/packages/dsh-workspace-manager`.

**Отдельный CLI-профиль:**

```powershell
dsh plugin --profile web add C:/git/DSH/packages/dsh-workspace-manager
```

## Команды пакета

Из каталога пакета: `pnpm run build` собирает Host и Client, `pnpm run build:host` и `pnpm run build:client` собирают их по отдельности. `pnpm run test` запускает тесты, `pnpm run typecheck` проверяет типы, `pnpm run verify` проверяет клиентский бандл. `pnpm run check` выполняет сборку, тесты и проверку бандла.
