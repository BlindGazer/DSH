# OpenAI Hub technical reference (English)

This English-language reference describes runtime internals. For user actions and limitations, see [Features (RU)](Features.md), [Features (EN)](Features_EN.md), [Examples (RU)](Examples.md), and [Examples (EN)](Examples_EN.md).

## Names and identifiers

- Installable package: `@kalex/dsh-openai-hub`.
- Remote service key: `openai-hub`; Remote namespace: `openaiHub`.
- The plugin registers one static LLM provider route: `openai-hub`. The **Provider ID** field sets the account label (`accountLabel`), not the route.
- The optional `displayName` falls back to `accountLabel`. Changing only the name preserves model keys. Changing `accountLabel` changes the `<accountLabel>/<upstream model ID>` keys without rewriting historical references.
- Provider group: `OpenAI Hub`.
- An external DSH subagent presentation may prepend `openai-hub/` to the public model ID; that prefix is not part of the plugin model name.
- Credential Store references use the SDK-compatible internal form `openai_hub_device_code_<8-hex-hash>` or `openai_hub_browser_oauth_<8-hex-hash>`. The OpenSpec logical reference is `openai-hub-<authMethod>-<8-hex-hash(accountId)>`; the underscore spelling is an internal adapter key required by the SDK validator. Neither form contains tokens.

## Storage and request flow

```mermaid
flowchart LR
  UI[Client settings] -->|openaiHub Remote| H[Host service: openai-hub]
  H -->|static route: openai-hub| L[DSH LLM registry]
  H -->|resolve internal credential key| C[DSH Credential Store]
  H -->|authenticated catalog and quota requests| O[OpenAI API]
```

On successful authorization, the Host stores credentials in Credential Store and persists only non-secret account configuration. For a chat request, the adapter resolves the account from the public model namespace, retrieves its protected credential, and sends the original upstream model ID. A label change does not move the credential record.

Browser OAuth uses a localhost callback URL on port 1455. The Host validates the callback origin, path, and state before exchanging the authorization code.

## Catalog and fallback behavior

The Host merges the API and local `pi-ai` catalogs by upstream ID. A successful empty API response uses the local catalog. A refresh error retains the last available list and sets a separate Host status. Only the first post-login request and explicit model refreshes can trigger a notification. Joining a pending request does not duplicate it, and later snapshots do not replay background errors.

Unknown API models use the bundled Codex protocol metadata template. API context and output token limits override that template when supplied. Persisted ID, context, and output metadata survive Loader configuration remounts. Saving account settings uses the normal DSH Loader lifecycle; an incomplete initial catalog resumes in the new Host instance after a remount.

## Per-account quota tracking

The chat quota indicator reads the SDK's per-session `modelDirectories.directoryFor(sessionId).store` selection, not conversation history. Opening a visible chat or switching sessions or Hub models triggers a one-time account snapshot check, even for an unknown or unavailable route. Concurrent views share the request; an already dispatched snapshot predating the transition is not sufficient. The indicator requires a matching Hub account and at least one known limit window. Only a routable selection of an enabled model or an open account dialog retains polling for a signed-in account with auto-refresh enabled. The account list alone does not start polling. The dialog and chats share one timer and one pending refresh per account. Closing the last view, disabling auto-refresh or unloading the plugin stops the timer, removes the visibility listener and cancels the background call through the RC1 Remote signal. A hidden page pauses polling. On return each still-active account refreshes once.

A retry after an uncertain reset result reuses the pending request and its idempotency key. It does not create a new request for a different card.
