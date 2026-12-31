export function validFolder(name: string): boolean {
    return (
        name.length > 0 &&
        !/[<>:"/\\|?*\p{Cc}]/u.test(name) &&
        !/[. ]$/.test(name) &&
        !/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³]) *(?:\.|$)/i.test(name)
    );
}

// Только для предпросмотра и демо. На Host путь проверяется по файловой системе.
export function previewDestination(basePath: string, folderName: string): string {
    const windows = /^(?:[a-z]:[\\/]|\\\\)/i.test(basePath);
    const base = windows ? basePath.replaceAll('/', '\\') : basePath;
    const separator = windows ? '\\' : '/';
    return `${base.endsWith(separator) ? base : `${base}${separator}`}${folderName}`;
}
