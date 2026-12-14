import { checkToolArguments } from './tool-arguments.ts';

checkToolArguments(process.argv.slice(2), 'vitest');
// Задаём окружение до загрузки Vitest и Vite, в том числе для их собственных кэшей.
await import('../configs/vitest-temp.ts');

process.argv.splice(process.argv[2] === 'run' ? 3 : 2, 0, '--configLoader=native');
await import(new URL('../node_modules/vitest/vitest.mjs', import.meta.url).href);
