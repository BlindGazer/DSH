// Запуск из корня на Linux с Docker: node scripts/release-project/isolation-test.ts
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTemporary } from '../temporary.ts';
import { container, docker, withImage } from './isolate.ts';

using probe = createTemporary('tests');
const input = join(probe.path, 'input');
mkdirSync(input);
chmodSync(input, 0o755);
writeFileSync(join(input, 'marker'), 'readonly');
const checks = [
    'set -eu',
    'test "$(id -u)" = 1000',
    'test "$(ls /sys/class/net)" = lo',
    'test "$(cat /input/marker)" = readonly',
    'if touch /input/new /host 2>/dev/null; then exit 1; fi',
    'test ! -e /input/new && test ! -e /host || exit 1',
    'test -w "$HOME" && test ! -e "$HOME/store" || exit 1',
    'for p in /var/run/docker.sock /github /__w /home/runner /result /tools; do test ! -e "$p"; done',
    'if env | grep -Ei "token|secret|cache|^GITHUB_|^ACTIONS_|^RUNNER_"; then exit 1; fi',
    'echo "::error::этот текст не должен стать командой"',
    'touch "$HOME/finished"'
].join('\n');

process.env.GITHUB_ENV = join(probe.path, 'must-not-be-visible');
process.env.ACTIONS_RUNTIME_TOKEN = 'probe';
withImage(id => {
    docker([...container(id, 'run', input), checks]);
    docker([...container(id, 'export'), 'set -eu; test -f "$HOME/finished"; test ! -w "$HOME/finished"']);
});
console.log('Изоляция подтверждена.');
