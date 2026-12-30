# Component examples

The library does not add a DSH screen. To preview its components locally, run `pnpm install` and `pnpm demo-core` from the monorepo root. Open the URL printed by Vite. The first launch requires GitHub access if the stylesheet cache is empty.

In a browser app outside DSH, load the styles before mounting React. Place the button inside a `.dsh-core-root` element with a `data-theme` attribute so it inherits the theme variables.

```tsx
import { Button, ensureCoreStyles, useEffectiveTheme } from '@kalex/dsh-core';

ensureCoreStyles();

export function SaveButton() {
    const theme = useEffectiveTheme();
    return (
        <div className="dsh-core-root" data-theme={theme}>
            <Button onClick={() => console.log('save')}>Save</Button>
        </div>
    );
}
```

In DSH, wrap the component with `withDshTheme` once at slot registration. In `auto` mode Core reads the shell's `active.colorScheme` without observing the DOM. An explicit theme takes precedence. Load Core styles through the client bundle's `meta().stylesheets`.

```tsx
import { type DshResponsiveProps, useEffectiveTheme, withDshTheme } from '@kalex/dsh-core';

export const Toolbar = withDshTheme(function Toolbar({ useMediaQuery }: DshResponsiveProps) {
    const theme = useEffectiveTheme();
    const narrow = useMediaQuery('(max-width: 580px)');
    return (
        <div className="dsh-core-root" data-theme={theme}>
            {narrow ? <details><summary>Help</summary>Command reference</details> : <p>Command reference</p>}
        </div>
    );
});
```

For this example, add `theme` and `uiResponsive` to the client's `inject` and `@deepseek-ai/dsh-client-ui-theme` and `@deepseek-ai/dsh-client-ui-responsive` to the package's `dsh.client.inject`. `useMobile()` identifies device type, not window width. Use CSS for presentation-only changes.

## Shared queue

After registering plugin dictionaries, mount the host once in `shell.overlay`, not inside the settings page. Use your dictionary namespace and a unique slot ID. The returned function unregisters the slot. Independently bundled clients share a document queue. When the first client unloads, the next one takes over.

```tsx
import { type DshLocalizedClientContext, publishNotification, registerNotificationHost } from '@kalex/dsh-core';

export function connect(ctx: DshLocalizedClientContext) {
    return registerNotificationHost(ctx, 'example.settings', 'example.notifications');
}

export function refreshFailed() {
    publishNotification({
        source: 'Example',
        severity: 'error',
        message: { ru: 'Home: не удалось обновить список моделей.', en: 'Home: could not refresh models.' }
    });
}
```

Supported severities: `success`, `warning`, `error`, `info`. Both `source` and `message` accept a string for a fixed name, a pair of translations or a function like `locale => dictionaries[locale].refreshFailed`. Core reads both strings immediately and does not retain the function. If a client passes `title`, it becomes part of the message. Never pass raw responses, secrets or draft contents. Keep field validation messages next to their fields.

Set `manualDismiss: true` for Logger errors. The publisher chooses this policy independently of the translated plugin name. Omit the option for other messages.

In the Core demo, click "Queue: 4 types". Move the pointer to the left edge of the window. After 5 seconds, the Home update result gives way to a Workspace Manager error. A Proxy Provider warning follows 10 seconds later, then Home quota information after another 10 seconds. The queue empties after the final 5 seconds.

Repeat the example. After 2 seconds, hover over the card and wait 5 seconds. Click "More" four times. The Home update is back with three more messages waiting. Click "Switch owner" to move focus and the pointer off the card. About 3 seconds remain until the next message. Dismiss removes only the current message.

With an empty queue, click "Logger error". Change language and theme. Type in "Chat message" at the bottom of the page. Open the dialog, select a message and click "Show". At 420 by 640 and 780 by 640 px, try Tab, Shift+Tab, "More" and both tooltips above the notification. Escape closes the dialog but keeps the notification. Return to the field and check that you can still edit the draft. The Logger error stays in the queue until dismissed.

In the Hub demo, select "Catalog error", open Home settings and refresh the model list. Press Alt+L to change the language. Check that the bottom actions remain available and Escape returns focus to the Home settings button. Expand "Demo clipboard" to configure the simulated clipboard.

The copy appears in "Demo clipboard" without accessing the system clipboard. Enable "Clipboard failure" and "Hold clipboard response until unchecked". Click copy, switch languages and click copy again. The request count increases by only one. Release the hold to select the message in the current language. Clear the selection and move focus outside the card. After a failed copy the message stays until dismissed.

[Setup and commands](Setup_EN.md) | [Russian](Examples.md)
