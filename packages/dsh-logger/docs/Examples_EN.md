# Settings in DSH

1. Open **Settings** > **DSH logger** or select **Plugins** > **Plugin logs** > **Components** > **Plugin logs** (`dsh-logger`). Turn on the switch under **Global settings** and set **Default level** to `Info`.
2. Keep the default directory (`$DSH_HOME/dsh-logger`, usually `~/.dsh/dsh-logger`) or enter an absolute path in **Log directory**. If set, `DSH_PROFILE_PATH` still takes precedence over `DSH_HOME`.
3. If needed, set **Maximum file size, MiB**, for example `1`. The minimum is 1 KiB (1,024 bytes). Under **Connected plugins**, check that logging for your package is not disabled and that its own level, if set, allows `info`. The list shows registered packages and packages with saved settings, not all installed plugins.
4. Click **Save**. If you are changing directories, review the **Will be deleted** list and back up any logs you need before clicking **Change**.

### Check the first record

After saving, send a safe `info` event from an already connected Host plugin. For example, if your test package is named `@example/logger-demo`, make this call in a test action handler after the logger connects:

```ts
import { createOptionalLogger } from '@kalex/dsh-logger-core';

// In the Host plugin: context is its Cordis context.
const logger = createOptionalLogger(context, '@example/logger-demo');
// In the action handler after saving the settings:
logger.record({ event: 'logger-check', level: 'info' });
```

In the directory shown as **Resolved path**, open `@example-logger-demo.jsonl`. The first record looks like this, with the actual write time in UTC in `timestamp`:

```json
{"timestamp":"2026-03-04T05:06:07.008Z","event":"logger-check","level":"info","packageName":"@example/logger-demo","source":"host"}
```

If the file already contained records, look for `logger-check` among the new lines. It is normal for the file not to exist before the first matching event.

[Русский](Examples.md)
