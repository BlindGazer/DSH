# Components and themes

## Components

- Buttons: `Button`, `IconButton`, `CollectionAddButton`.
- Inputs and controls: `TextField`, `ThemedSelect`, `Checkbox`, `SwitchControl`, `RadioCardGroup`.
- Tabs and overlays: `Tabs`, `Modal`, `Popover`, `Tooltip`, `Notification`, `NotificationHost`.
- Loading and progress: `Skeleton`, `Spinner`, `ProgressBar`, `ChildrenLazy`, `CircularProgress`, `LinearProgress`.
- Expandable code block: `CodeDisclosure`.

A standalone `Notification` outside the queue stays open until dismissed. You can select the text or use the copy button. If copying through the Clipboard API fails, the component selects the text for manual copying. Keep secrets out of the title and message.

For operation results, use the [shared queue](Examples_EN.md#shared-queue). `publishNotification` displays a status icon, source and a single message. The copy icon to the right of the source copies the entire message without button labels. If the clipboard is unavailable, the text is selected for manual copying. "More" shows the number of other messages and moves the current one to the end. Dismiss removes only the visible message. Identical queued messages are not repeated. Changing the language, theme or client displaying the queue preserves the messages in the current document. Reloading the page clears them.

Queued success and info messages stay visible for 5 seconds, warnings and errors for 10 seconds. Dismiss Logger errors and messages that failed to copy manually, even if a later copy succeeds.

Only the visible message uses time. Hovering over the card, focusing a control inside it, selecting its text, waiting for the clipboard or switching to another browser tab pauses the timer. The remaining time survives a pause, selecting "More" and changes of page, language, theme, dialog or client.

The queued notification stays 16 px from the right and bottom edges of the viewport. Copy and dismiss tooltips appear above it. On a page, use `var(--dsh-notice-space, 0px)` for bottom padding in the scrollable area containing the fields. It includes the message height and clearance. An open `Modal` reserves this space automatically.

Tab and Shift+Tab cycle through the dialog and notification actions. Escape closes the top dialog and returns focus to its opener. Use `initialFocus="dialog"` to focus the dialog rather than the first button. While saving, `closeDisabled` blocks the close icon, Escape and backdrop clicks. Disable the `footer` actions separately in the client.

`RadioCardGroup` keeps the responsive card grid by default. With `layout="vertical"`, options stay in a single column at any width. Below 540 px of container width, descriptions wrap below their labels and rows grow to fit. Set `shortDescription` on an option to show a shorter version in narrow rows.

On hover or keyboard focus, `Tooltip` fits short labels to their text and wraps long ones, including unbroken strings. Width is capped at 300 px including 8 px vertical and 12 px horizontal padding, with 12 px clearance from the window edges. Without `side`, multiline tips try above first, then below; single lines prefer the right. Placement tracks wrapping after a language change, window resizing and scrolling. Use `Popover` for interactive content.

`ThemedSelect` opens below the field or above it when space is limited. Long menus scroll independently of the panel or dialog. Arrow keys skip disabled options, Enter selects an option, and Escape closes the menu and returns focus to the field. With `search`, you can start typing immediately. Clicking or moving focus outside both the field and its menu dismisses the list.

The menu inherits the theme but lives outside the field container. Target `menuClassName` and `optionClassName` directly without selectors that depend on the field's ancestors.

## Themes

The `--dsh-ui-*` CSS variables define colors, borders, shadows, and status colors (`info`, `success`, `warning`, `danger`) for light, dark, and custom themes. To use the shared styles, load the theme CSS (`ensureCoreStyles` or `buildCoreThemeStyles`) and set `data-theme` from `useEffectiveTheme()` on a root element such as `.dsh-core-root`.

## Hooks and utilities

- `useDebouncedValue` updates a value after changes have stopped for a given interval.
- `readSavedLocale` and `persistLocale` read and save the language preference. `resolveDshLocale` determines the interface language from an explicit choice or the shell language.
- `useEffectiveTheme` and `useDshThemeRevision` provide the current theme and its revision.
- `cx` combines CSS class names; `formatMessage` replaces positional placeholders such as `{0}` and `{1}`.
- `sanitizeHostInput` normalizes a host address entered by the user. `extractHost` extracts the host and any non-default port from a URL or returns `null` on failure.

The package groups components, themes, hooks, utilities, types, and constants; it has no Host service or plugin entry point. Components use React and TypeScript with Sass styles. Vite builds the library, and Vitest runs the tests.

[Examples](Examples_EN.md) | [Русский](Features.md)
