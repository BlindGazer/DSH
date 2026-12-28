# Settings in DSH

1. Open **Plugins** > **Plugin logs** > **Settings** (`@kalex/dsh-logger`). The editor appears above the component list. There is no separate Logger section in general DSH settings. Turn on the switch under **Global settings** and set **Default level** to `Info`.
2. Keep the default directory (`$DSH_HOME/dsh-logger`, usually `~/.dsh/dsh-logger`) or enter an absolute path in **Log directory**. If set, `DSH_PROFILE_PATH` still takes precedence over `DSH_HOME`.
3. If needed, set **Maximum file size, MiB**, for example `1`. The minimum is 1 KiB (1,024 bytes). Under **Connected plugins**, check that logging for your package is not disabled and that its own level, if set, allows `info`. The list shows registered packages and packages with saved settings, not all installed plugins.
4. To override a setting, search for a package by name and expand it using the button on the right. Choose the global level or leave the limit empty to inherit that setting. **Reset to global settings** clears overrides without changing the package switch. Turning off the global switch stops logging for all packages.
5. Under **Additional data masking**, add a key (for example, `email`) or an exact path (`user.email`). Keys and paths have separate lists both globally and for each package. Each list can hold up to 256 rules. Keys must be 1 to 128 characters long. Use letters A-Z or a-z, digits, hyphens, or underscores in paths and separate names with dots. Package rules supplement global rules. Required protection cannot be disabled.
6. Click **Save**. When changing directories, compare both paths and the **Will be deleted** and **Will be preserved** lists. Back up any logs you need before clicking **Change**. Cancelling the directory change restores the old path but keeps other edits in the form.

Directory and size errors appear below the fields. A rejected save keeps your changes in the editor. A cleanup warning means the settings were saved, but some old logs remain. You can copy and dismiss operation notifications individually. **Cancel** restores the saved settings. **Reload** fetches them again and warns before discarding your edits.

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
