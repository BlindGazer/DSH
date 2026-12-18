# Log security

Recording is off by default. Global settings show the mandatory protected keys. You can edit additional keys and paths within `data` globally or per package. Logger also masks recognizable secrets in strings in `data`, `event`, `phase` and `operation`. Do not log secrets or personal data: unstructured text may contain values that cannot be identified.

Only Logger processes `diagnostic` on local Host events after checking the log level. The log stores the message and exception as `data.message` and `data.error`. Logger settings do not change chat messages.

For `Error` objects, Logger preserves `stack` and `cause` when available. Each string in `data` is limited to 4096 characters. If a record exceeds the file limit, Logger trims stacks first, then causes, then other data.

Choose a directory with appropriate access permissions. The file limit caps log size but does not replace access controls.

[Russian](Security.md)
