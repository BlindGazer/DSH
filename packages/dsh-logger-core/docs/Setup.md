# Подключение и команды

Для внешнего TypeScript-проекта скачайте `dsh-logger-core.tgz` из раздела **Assets** нужного [стабильного выпуска](https://github.com/BlindGazer/DSH/releases). В проекте-потребителе выполните `pnpm add <путь-к-архиву>`. Пакет не опубликован в npm и не устанавливается через DSH CLI.

Внутри монорепозитория одноименный алиас ведет прямо на TypeScript-исходники. Не добавляйте библиотеку в зависимости внутренних пакетов. Команды из корня клона:

```bash
pnpm install
pnpm --filter @kalex/dsh-logger-core build
pnpm --filter @kalex/dsh-logger-core test
pnpm check
```

Если готового архива нет, после сборки выполните `pnpm pack` в каталоге библиотеки и установите полученный архив из проекта-потребителя той же командой.

[Пример API](Examples.md) | [English](Setup_EN.md)
