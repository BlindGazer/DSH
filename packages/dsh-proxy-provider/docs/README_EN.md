# [@kalex/dsh-proxy-provider](..)

[![DSH >=0.4.0-rc.1](https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.1-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![undici 8.14.1](https://img.shields.io/badge/undici-8.14.1-B93868)](https://undici.nodejs.org/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](../../../LICENSE.md)

> [GitHub BlindGazer/DSH](https://github.com/BlindGazer/DSH)

A DeepSeek Harness (DSH) plugin for connecting model providers through proxies. On the plugin's **Settings** tab, you can create HTTP, HTTPS, or SOCKS5 profiles, test the connection, and assign a profile to a provider. **Models** opens the same editor.

For an ordinary request, the plugin looks for an exact destination route (host and port) first, then falls back to the hostname. Different ports on the same host can use different routes. A conflict occurs when providers have the same address key but different connection settings.

## OpenAI Hub exception

[OpenAI Hub](../../dsh-openai-hub/docs/README_EN.md) works without this plugin. To route Hub requests through a proxy, assign a profile in the **OpenAI Hub** (`openai-hub`) row. Without that binding, Proxy does not assign a proxy for Hub, even if another provider has a route to the same host. If the assigned proxy is unavailable, Proxy does not retry directly. The Hub binding does not create hostname routes or change browser network settings.

## Installation

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](Setup_EN.md#from-a-local-checkout) instead.

**DSH Desktop:** open **Plugins** > **Add plugin**, paste `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz`, then select **Install** > **Enable now**. Restart the app if DSH prompts you to. For a local build, enter the absolute path to the package directory in the same field instead of the archive URL.

**Terminal:** replace `web` with your CLI profile name. The Desktop app manages the `desktop` profile.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz
```

Stack: TypeScript, React, Cordis, undici, Vite, and Vitest.

[Examples in DSH](Examples_EN.md) | [Features](Features_EN.md) | [Installation and commands](Setup_EN.md) | [Security](Security_EN.md) | [Русский](../README.md)
