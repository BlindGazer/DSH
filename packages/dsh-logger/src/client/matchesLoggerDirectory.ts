const drive = /^[A-Za-z]:\//;
const share = /^\/\/([^/]+)\/+([^/]+)(?:\/|$)/;

// Сравниваем результат resolve хоста, не платформу браузера. У UNC корень включает имя ресурса.
export function absoluteDirectory(path: string, windows: boolean, currentRoot?: string): string | undefined {
    const value = windows ? path.replaceAll('\\', '/') : path;
    if (value.includes('\0')) return undefined;
    const unc = windows ? share.exec(value) : null;
    const device = windows ? drive.exec(value)?.[0] : undefined;
    const prefix = unc?.[0] ?? device ?? (value.startsWith('/') ? '/' : undefined);
    if (!prefix) return undefined;
    // Только запрос может не содержать устройства. В ответе хоста нужен полный путь.
    const root = unc ? `//${unc[1]}/${unc[2]}/` : (device ?? (windows ? currentRoot : '/'));
    if (!root) return undefined;
    const parts: string[] = [];
    for (const part of value.slice(prefix.length).split('/')) {
        if (part === '..') parts.pop();
        else if (part && part !== '.') parts.push(part);
    }
    return root + parts.join('/');
}

export function matchesLoggerDirectory(request: string, resolved: string, current: string): boolean {
    const windows = /^[A-Za-z]:[\\/]|^\\\\/.test(current);
    if (!windows && !current.startsWith('/')) return false;
    const actual = absoluteDirectory(resolved, windows);
    if (!actual) return false;
    // У пустого поля нет пути на клиенте: профиль известен только хосту.
    if (!request) return actual.endsWith('/dsh-logger');
    // В Windows рабочий каталог хоста может находиться на диске или на сетевом ресурсе.
    const currentRoot = windows ? (drive.exec(actual) ?? share.exec(actual))?.[0] : undefined;
    return absoluteDirectory(request, windows, currentRoot) === actual;
}
