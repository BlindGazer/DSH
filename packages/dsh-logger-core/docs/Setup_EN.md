# Setup and commands

For an external TypeScript project, download `dsh-logger-core.tgz` from **Assets** in the desired [stable release](https://github.com/BlindGazer/DSH/releases). From the consuming project, run `pnpm add <path-to-archive>`. The package is not published to npm and is not installed through the DSH CLI.

Inside the monorepo, the same alias resolves directly to TypeScript source. Do not declare the library as an internal package dependency. Run these commands from the checkout root:

```bash
pnpm install
pnpm --filter @kalex/dsh-logger-core build
pnpm --filter @kalex/dsh-logger-core test
pnpm check
```

If the release archive is missing, build the library, run `pnpm pack` in its directory, and install the resulting archive from the consuming project with the same command.

[API example](Examples_EN.md) | [Russian](Setup.md)
