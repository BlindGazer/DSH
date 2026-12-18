# Commands and Usage

## Commands

Run `pnpm install` from the monorepo root first. Run the remaining commands from `packages/dsh-core`:

```bash
# Build the library and generate type declarations
pnpm run build

# Run unit tests
pnpm run test

# Run tests in watch mode
pnpm run test:watch

# Verify release artifacts
pnpm run verify

# Full check: build + tests + verify
pnpm run check
```

## Usage

Within the monorepo, import components and utilities from the package:

```typescript
import { Button, ThemedSelect, SwitchControl, buildCoreThemeStyles } from '@kalex/dsh-core';
```

Use `react` and `react-dom` at `^19.3.1` in external projects. The import stays the same. The package is not published to npm: download `dsh-core.tgz` from **Assets** in the desired [stable release](https://github.com/BlindGazer/DSH/releases) and install it with `pnpm add <path-to-archive>` from the consuming project. If the archive is missing, run `pnpm pack` in the library directory after building and install the resulting archive with the same command.
