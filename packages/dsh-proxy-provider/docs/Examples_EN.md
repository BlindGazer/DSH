# Examples in DSH

## Assign a proxy to a provider

1. In model settings, select **Proxy settings**.
2. Create a profile with a name, protocol, host, and port. Add credentials if the proxy requires them.
3. Run a connection test and check the result and latency.
4. Select the profile for a provider. For ordinary requests, Proxy looks for the exact host and port first, then the hostname without the port. For example, `api.example.com:8443` and `api.example.com:9443` can use different routes. If the address key matches but connection settings differ, check the conflict notice to see which profile was applied.

For OpenAI Hub, assign a profile in the **OpenAI Hub** (`openai-hub`) row. Hub works without Proxy. Without a separate binding, Proxy does not use another provider's hostname route for Hub requests. If the assigned proxy fails, Proxy does not retry directly. Browser network settings are separate.

## Transfer settings between storage locations

Use this workflow for separate storage locations, such as two DSH installations with different `DSH_HOME` directories. With a shared `DSH_HOME`, Proxy uses the same configuration by default: switching DSH profiles does not create separate storage.

1. In the source installation, select **Export** to download the JSON file. Credentials are excluded by default. To transfer them, select **Include credentials** before exporting and set a password to encrypt them.
2. **Before selecting a file**, use **Export** in the destination installation to back up its settings. If you also need to back up credentials, include them in the encrypted export. Importing exported JSON replaces the current proxy profiles and provider bindings instead of merging with them.
3. In the destination installation, select **Import** and choose the source JSON. If **Include credentials** was off during export, import starts immediately. If it was on, a dialog opens even if none of the profiles had credentials. Enter the export password and select **Decrypt & Import**, or choose **Import Without Credentials**.
