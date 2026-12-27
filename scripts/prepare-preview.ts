import { appendFileSync, readFileSync } from 'node:fs';
import { previewVersion } from './release-version.ts';
import { syncVersions } from './version-sync.ts';

// Только одноразовая копия для упаковки. Библиотеки уже собраны и проверены именно на head PR.
if (process.env.GITHUB_EVENT_NAME === 'pull_request' && process.env.STABLE_TAG) {
    const { GITHUB_EVENT_PATH, GITHUB_ENV, STABLE_TAG } = process.env;
    if (!GITHUB_EVENT_PATH || !GITHUB_ENV) throw new Error('Нет данных запуска упаковки');
    const { pull_request } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
    const version = previewVersion(STABLE_TAG, pull_request.labels, pull_request.head.ref);
    syncVersions(process.cwd(), ['--preview', version]);
    appendFileSync(GITHUB_ENV, `PREVIEW_VERSION=${version}\n`);
}
