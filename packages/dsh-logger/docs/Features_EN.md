# Features

The plugin writes structured records to JSONL files. File names replace `/` with `-`: for example, records from `@scope-a/b` and `@scope/a-b` can share `@scope-a-b.jsonl`. Each record keeps the exact package name in `packageName`.

Each new `host` or `client` line has a top-level `timestamp`, even without `data`. Logger sets the write time using the server clock in ISO 8601 format (UTC with milliseconds, for example `2026-03-04T05:06:07.008Z`). A plugin's `data.timestamp` is separate and cannot override the write time. Older lines may have no `timestamp`; Logger does not backfill them.

The limit counts all UTF-8 bytes, including `timestamp` and the newline.

- If the new line fits on its own (including after truncation) but would put the file over its limit, the plugin drops whole lines, oldest first.
- If the new line exceeds the limit on its own, the plugin tries to shorten `data` and marks it with `[Truncated]`.
- If the line still does not fit, the plugin skips the record and leaves the old lines in the file.

Enter the limit in MiB in settings. The minimum is 1 KiB (1,024 bytes).

- `shared`: settings schemas and data masking rules.
- `host`: the Cordis service `dshLoggerService`, settings storage through Config Editor, filtering, and writing to disk.
- `client`: a React panel for global settings and per-package overrides.

From your plugin's Host code, call `createOptionalLogger(context, packageName)` from `@kalex/dsh-logger-core`. Pass the exact npm package name. The package registers even when logging is off. If it connects after you open the settings panel, refresh the list.

[Examples](Examples_EN.md) | [Русский](Features.md)
