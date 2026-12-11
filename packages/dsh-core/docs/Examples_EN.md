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

[Setup and commands](Setup_EN.md) | [Russian](Examples.md)
