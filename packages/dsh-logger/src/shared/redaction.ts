const fragments = ['token', 'authorization', 'cookie', 'password', 'secret', 'credential', 'api_key'];
const exact = [
    'access',
    'refresh',
    'accountId',
    'chatgpt-account-id',
    'deviceCode',
    'userCode',
    'codeVerifier',
    'codeChallenge',
    'verificationUri',
    'callbackUrl',
    'authUrl'
];
export const BASE_KEYS = Object.freeze([...fragments, ...exact]);
const normalized = (key: string) => key.toLowerCase().replace(/[-_]/g, '');
const exactNames = new Set(exact.map(normalized));
const partialNames = fragments.map(normalized);
const mask = '[Redacted]';

export function protectedKey(key: string, oauth: boolean): boolean {
    const name = normalized(key);
    if (oauth && (name === 'code' || name === 'state')) return true;
    return exactNames.has(name) || partialNames.some(part => name.includes(part));
}

// Обрабатываем только присваивания: слова token и accountId в описании ошибки полезны сами по себе.
const assignment = /(?<![\w-])([\w-]+)(?:\\?["'])?\s*[:=]\s*/g;
const quoted = /"(?:[^"\\]|\\.)*(?:"|$)|'(?:[^'\\]|\\.)*(?:'|$)/y;
const bare = /(?:Bearer[ \t]+|Basic[ \t]+)?[^\s,;&"'{}]+/iy;
const header = /[^\r\n]+/y;
const url = /[^\s"'<>]+/y;
const escaped = /\\"[^\r\n]*?(?:\\"(?=[,}\s]|$)|$)/y;
const oauthForm =
    /(?:^|[?&#])(?:grant_type|code[_-]?verifier|redirect_uri)=|(?:^|[?&#])code=[^\s&]*&state=|(?:^|[?&#])state=[^\s&]*&code=/i;

function maskOAuthParameters(segment: string): string {
    if (!oauthForm.test(segment) && !/(?:oauth|auth\.|callback|authorize|login)/i.test(segment)) return segment;
    return segment.replace(/((?:^|[?&#])(?:code|state)=)[^\s&#"']+/gi, `$1${mask}`);
}

// Значение защищенного поля может быть массивом или объектом даже внутри текста ошибки.
function endOfContainer(value: string, start: number) {
    let depth = 0;
    for (let i = start; i < value.length; i++) {
        const char = value[i];
        if (char === '"' || char === "'") {
            quoted.lastIndex = i;
            if (!quoted.test(value)) return value.length;
            i = quoted.lastIndex - 1;
        } else if (char === '{' || char === '[') depth++;
        else if ((char === '}' || char === ']') && --depth === 0) return i + 1;
    }
    return value.length;
}

// Учитываем только прямое поле network.code. Код OAuth внутри вложенной причины по-прежнему защищен.
function networkCodes(value: string) {
    const offsets = new Set<number>();
    const scope: boolean[] = [];
    for (const match of value.matchAll(/"network"\s*:\s*\{|"(?:[^"\\]|\\.)*"|[{}]/g)) {
        const token = match[0];
        if (token.endsWith('{')) scope.push(token !== '{');
        else if (token === '}') scope.pop();
        else if (token === '"code"' && scope.at(-1)) offsets.add(match.index + 1);
    }
    return offsets;
}

export function sanitizeText(input: string): string {
    if (!/[:=]|\b(?:Bearer\s|Basic\s|sk-|eyJ)/i.test(input)) return input;
    let value = input;
    // Отделяем диагностический текст от приложенных аргументов, даже если они похожи на стек.
    if (value.includes('Received arguments:')) value = value.replace(/(\r?\n\r?\nReceived arguments:\r?\n)[\s\S]*/, `$1${mask}`);
    if (/(?:code|state)=/i.test(value)) value = value.replace(/\S+/g, maskOAuthParameters);
    const oauthJson =
        /\boauth2?(?:_callback(?:_\w+)?)?\b/i.test(value) ||
        (/\b(?:callback|code[_-]?verifier|grant_type|redirect_uri)\b/i.test(value) &&
            /["'](?:state|code[_-]?verifier|grant_type|redirect_uri)["']\s*:/i.test(value));
    const network = oauthJson && value.includes('"network"') ? networkCodes(value) : undefined;
    let output = '';
    let cursor = 0;
    for (const match of value.matchAll(assignment)) {
        const key = match[1];
        if (!key || match.index < cursor || !protectedKey(key, oauthJson && match[0].includes(':'))) continue;
        const start = match.index + match[0].length;
        if (network?.has(match.index) && /^"[A-Z][A-Z0-9_]*"/.test(value.slice(start))) continue;
        const first = value.charAt(start);
        if (first === '[' || first === '{') {
            output += value.slice(cursor, start) + mask;
            cursor = endOfContainer(value, start);
            continue;
        }
        const quote = value.startsWith('\\"', start) ? '\\"' : first === '"' || first === "'" ? first : '';
        const isHeader = /cookie/i.test(key) || (/authorization/i.test(key) && match[0].includes(':'));
        const isUrl = /(?:url|uri)$/i.test(key);
        const pattern = quote.length === 2 ? escaped : quote ? quoted : isHeader ? header : isUrl ? url : bare;
        pattern.lastIndex = start;
        if (!pattern.test(value)) continue;
        output += value.slice(cursor, start) + quote + mask + quote;
        cursor = pattern.lastIndex;
    }
    const text = cursor ? output + value.slice(cursor) : value;
    return text
        .replace(/(\b(?:Bearer|Basic)[ \t]+)[\w+/=~.-]+/gi, `$1${mask}`)
        .replace(/(:\/\/)[^\s/@]+@/g, `$1${mask}@`)
        .replace(/\b(?:sk-[\w-]{12,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g, mask);
}
