import { appendFileSync } from 'node:fs';
import { safeOutput } from './release-project/isolate.ts';

// Только подготовленный текст и проверенные значения: Actions интерпретирует строки журнала как команды.
export function report(message: string): void {
    console.log(safeOutput(message));
    const path = process.env.GITHUB_STEP_SUMMARY;
    if (path && !process.env.VITEST) appendFileSync(path, `${message}\n\n`);
}

// Не передаём раннеру необработанные исключения с именами файлов и полями манифестов из ветки.
export async function runStep(action: () => Promise<void>, failure?: string) {
    try {
        await action();
    } catch (error) {
        process.exitCode = 1;
        const reason = safeOutput(error instanceof Error ? error.message : 'Ошибка выполнения задания');
        console.error(reason);
        if (failure) {
            const detail = reason.slice(0, 512).replaceAll(/\s+/g, ' ').replaceAll('`', "'");
            report(`${failure}\n\nПричина: \`${detail}\``);
        }
    }
}
