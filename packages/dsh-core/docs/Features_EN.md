# Components and themes

## Components

- Buttons: `Button`, `IconButton`, `CollectionAddButton`.
- Inputs and controls: `TextField`, `ThemedSelect`, `Checkbox`, `SwitchControl`, `RadioCardGroup`.
- Tabs and overlays: `Tabs`, `Modal`, `Popover`, `Tooltip`, `Notification`.
- Loading and progress: `Skeleton`, `Spinner`, `ProgressBar`, `CircularProgress`, `LinearProgress`.
- Status indicator: `StatusDot`.
- Expandable code block: `CodeDisclosure`.

`Notification` stays open until dismissed. You can select the text or use the copy button; if copying through the Clipboard API fails, the component selects the text for manual copying. Keep secrets out of the title and message.

On hover or keyboard focus, `Tooltip` fits short labels to their text and wraps long ones, including unbroken strings. Width is capped at 300 px including 8 px vertical and 12 px horizontal padding, with 12 px clearance from the window edges. Without `side`, multiline tips try above first, then below; single lines prefer the right. Placement tracks wrapping after a language change, window resizing and scrolling. Use `Popover` for interactive content.

`ThemedSelect` opens below the field or above it when space is limited. Long menus scroll independently of the panel or dialog. Arrow keys skip disabled options, Enter selects an option, and Escape closes the menu and returns focus to the field. With `search`, you can start typing immediately. Clicking or moving focus outside both the field and its menu dismisses the list.

The menu inherits the theme but lives outside the field container. Target `menuClassName` and `optionClassName` directly without selectors that depend on the field's ancestors.

## Themes

The `--dsh-ui-*` CSS variables define colors, borders, shadows, and status colors (`info`, `success`, `warning`, `danger`) for light, dark, and custom themes.

Call `ensureCoreStyles()` to insert the shared styles into `<head>` and keep them up to date when the theme registry changes. If you manage styles yourself, `buildCoreThemeStyles()` returns the CSS as a string. In either case, set `data-theme` on the root element (such as `.dsh-core-root`) to the value returned by `useEffectiveTheme()`.

## Hooks and utilities

- `readSavedLocale` and `persistLocale` read and save the language preference. `resolveDshLocale` determines the interface language from an explicit choice or the shell language.
- `useEffectiveTheme` and `useDshThemeRevision` provide the current theme and its revision.
- `cx` combines CSS class names.
- `sanitizeHostInput` normalizes a host address entered by the user. `extractHost` extracts the host and any non-default port from a URL or returns `null` on failure.

The package groups components, themes, hooks, utilities, types, and constants; it has no Host service or plugin entry point. Components use React and TypeScript with Sass styles. Vite builds the library, and Vitest runs the tests.

[Examples](Examples_EN.md) | [Русский](Features.md)
