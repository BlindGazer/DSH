import { appendFileSync } from 'node:fs';

// Только подготовленный текст и проверенные значения: Actions интерпретирует строки журнала как команды.
export function report(message: string): void {
    console.log(message);
    const path = process.env.GITHUB_STEP_SUMMARY;
    if (path && !process.env.VITEST) appendFileSync(path, `${message}\n\n`);
}
