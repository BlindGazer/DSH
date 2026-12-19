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

[Setup and commands](Setup_EN.md) | [Russian](Examples.md)
