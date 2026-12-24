import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { GitHub } from './github-release.ts';
import { labelDigest, stableVersion } from './release-version.ts';
import { commitId, type StablePlan } from './stable-release.ts';

interface GitObject {
    type: string;
    sha: string;
}
interface Annotation {
    tag: string;
    message: string;
    sha: string;
    object: GitObject;
}

export async function stableTag(api: GitHub, version: string): Promise<Annotation | undefined> {
    if (!stableVersion.test(version)) throw new Error('Ожидается числовой стабильный тег');
    const refs = await api.request<{ ref: string; object: GitObject }[]>(`git/matching-refs/tags/${version}`);
    const matches = refs.filter(ref => ref.ref === `refs/tags/${version}`);
    if (!matches.length) return;
    const object = matches[0]?.object;
    if (matches.length !== 1 || object?.type !== 'tag' || !commitId.test(object.sha)) throw new Error(`Чужой тег ${version}`);
    const tag = await api.request<Annotation>(`git/tags/${object.sha}`);
    if (tag.sha !== object.sha || tag.tag !== version || tag.object.type !== 'commit' || !commitId.test(tag.object.sha))
        throw new Error(`Неверная аннотация ${version}`);
    return tag;
}

export function releaseProof(plan: StablePlan, files: ReadonlyMap<string, Buffer>): string {
    return releaseProofFromHashes(plan, archiveHashes(files));
}

export function archiveHashes(files: ReadonlyMap<string, Buffer>): Record<string, string> {
    return Object.fromEntries([...files].map(([key, bytes]) => [key, createHash('sha256').update(bytes).digest('hex')]));
}

export function releaseProofFromHashes(plan: StablePlan, hashes: Record<string, string>): string {
    const { repository, number, before, after, previous, version, snapshot } = plan;
    const assets = Object.fromEntries(
        Object.keys(hashes)
            .toSorted()
            .map(key => [key, hashes[key]])
    );
    return JSON.stringify({ repository, number, before, after, previous, version, snapshot, labels: labelDigest(plan.labels), assets });
}

// Создаём объект тега без локальной ссылки. Отправляется только один числовой тег, без force и без веток.
export function tagObject(plan: StablePlan, message: string, cwd = process.cwd()): string {
    if (!commitId.test(plan.snapshot) || !stableVersion.test(plan.version)) throw new Error('Неверный снимок или версия');
    const time = execFileSync('git', ['--no-replace-objects', 'show', '-s', '--format=%ct', plan.snapshot], {
        cwd,
        encoding: 'utf8'
    }).trim();
    const input = `object ${plan.snapshot}\ntype commit\ntag ${plan.version}\ntagger DSH Release <release@users.noreply.github.com> ${time} +0000\n\n${message}\n`;
    return execFileSync('git', ['--no-replace-objects', 'mktag'], { cwd, encoding: 'utf8', input }).trim();
}

export function sendTag(repository: string, token: string, oid: string, version: string) {
    if (!token || !commitId.test(oid) || !stableVersion.test(version) || !/^[\w.-]+\/[\w.-]+$/.test(repository))
        throw new Error('Неверная цель публикации');
    const auth = Buffer.from(`x-access-token:${token}`).toString('base64');
    execFileSync(
        'git',
        [
            '--config-env=http.extraHeader=DSH_TAG_AUTH',
            'push',
            '--no-follow-tags',
            `https://github.com/${repository}.git`,
            `${oid}:refs/tags/${version}`
        ],
        {
            env: { ...process.env, DSH_TAG_AUTH: `Authorization: Basic ${auth}`, GIT_TERMINAL_PROMPT: '0' },
            stdio: 'pipe'
        }
    );
}

export async function verifyTag(
    api: GitHub,
    plan: StablePlan,
    proof: string,
    cwd = process.cwd(),
    oid = tagObject(plan, proof, cwd)
): Promise<boolean> {
    const current = await stableTag(api, plan.version);
    if (!current) return false;
    if (current.sha !== oid || current.object.sha !== plan.snapshot || current.message.replace(/\r?\n$/, '') !== proof)
        throw new Error(`Не подтверждены владелец, байты или снимок тега ${plan.version}`);
    return true;
}

export async function ensureStableTag(
    api: GitHub,
    plan: StablePlan,
    files: ReadonlyMap<string, Buffer>,
    create: (oid: string, version: string) => void,
    checkPrevious: () => Promise<void>,
    cwd = process.cwd()
) {
    const proof = releaseProof(plan, files);
    const oid = tagObject(plan, proof, cwd);
    const guard = async () => {
        if (!(await verifyTag(api, plan, proof, cwd, oid))) throw new Error(`Отсутствует тег ${plan.version}`);
    };
    if (!(await stableTag(api, plan.version))) {
        if (await api.release(plan.version)) throw new Error('Выпуск уже есть, но тег отсутствует');
        await checkPrevious();
        create(oid, plan.version);
    }
    await guard();
    return guard;
}
