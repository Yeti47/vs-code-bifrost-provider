# Bifrost Copilot Provider

A minimal VS Code Copilot Chat model provider for a self-hosted [Bifrost](https://github.com/maximhq/bifrost) gateway.

Point it at your Bifrost base URL and virtual key, and it does the rest: models and their context window sizes are discovered automatically from Bifrost's `/v1/models` endpoint — no per-model configuration required.

## Setup

1. Install the extension (see [Packaging](#packaging) below).
2. Run **Bifrost: Configure Bifrost Connection** from the Command Palette.
3. Enter your Bifrost base URL (e.g. `https://bifrost.example.com`) and virtual key.
4. Open the Copilot Chat model picker — Bifrost's models will appear under the "Bifrost" vendor.

The virtual key is stored in VS Code's encrypted Secret Storage, never in settings. The base URL is stored in the `bifrost.baseUrl` setting.

## Features

- Automatic model discovery from Bifrost's `/v1/models` endpoint, across every provider it has configured.
- Streaming chat responses.
- Tool calling (for Copilot agent/edit mode).
- Readable picker labels in the form `Provider: Model` (e.g. `GitHub Copilot: Claude Sonnet 5.5`). Bifrost's own display name is used when it reports one; otherwise the label is derived from the model id. The full id is still shown as the model's detail.
- Image input for vision-capable models. Most Bifrost providers don't report input modalities, so when Bifrost is silent the extension checks another provider's copy of the same model, then Bifrost's public model registry (see below). Only models none of these know about are treated as text-only. Images returned by tools (e.g. integrated browser screenshots) are sent in a user message right after the tool results, since the Chat Completions `tool` role only takes text; for text-only models they are replaced by a short note.
- Thinking-mode reasoning shown live as it streams, for gateways that send it (`reasoning_content` or `reasoning` on the delta). Display only — nothing is replayed back to the API on later turns, so this doesn't help with providers (e.g. DeepSeek) that require reasoning to be echoed back on subsequent tool-calling turns.

### Profiles

Profiles tag your requests so Bifrost can tell them apart, e.g. one profile per project on a single virtual key. When a profile is selected, every chat request carries an `x-bf-profile: <profile name>` header, which you can match in Bifrost routing rules (e.g. send project A to one provider and project B to another) and filter on in the Bifrost dashboard.

- Click the profile entry (tag icon) in the status bar (or run **Bifrost: Select Profile**) to pick a profile, or **No profile** to stop sending the header.
- Choose **Configure Profiles…** in that picker (or run **Bifrost: Configure Profiles**) to add, rename or remove profiles.
- The profile list and the selected profile are stored in the `bifrost.profiles` and `bifrost.activeProfile` user settings, so you can also edit them by hand.
- The selection is global: it applies to every VS Code window, and you switch it when you switch projects. It can't be per-window because Copilot harness sessions run in one shared background process that sends all Bifrost requests through a single window, and those requests don't say which project they belong to.
- Profile names are sent verbatim as a header value, so they're limited to printable ASCII (max 128 characters, no leading/trailing spaces).

### OpenCode Go sessions (older Bifrost versions)

Since v2.6.0, Bifrost manages OpenCode Go sessions itself: requests carry a stable `x-opencode-session` header per virtual key, resolved from the client's headers. On Bifrost versions before v2.6.0, turn on the `bifrost.sendOpenCodeSessionHeader` setting: the extension then sends one stable id per conversation as `x-bf-eh-x-opencode-session`, which Bifrost forwards to OpenCode Go as `x-opencode-session`. It is off by default.

### Context size resolution

Not every Bifrost provider reports `context_length`/`max_input_tokens` (its OpenRouter passthrough does; providers like Ollama, Cloudflare Workers AI, or custom OpenAI-compatible ones typically don't). When Bifrost doesn't know, the extension tries, in order:

1. **Bifrost's own metadata** — used as-is when present.
2. **Cross-referencing other providers in the same Bifrost instance** — if the exact same model is also served by another configured provider that *does* report metadata (e.g. Moonshot's Kimi K3 via both OpenRouter and a second passthrough provider), that value is reused. Same gateway, same model, so this is trusted ahead of the external registry below.
3. **Bifrost's public model registry** (`getbifrost.ai/datasheet`) — a best-effort lookup by base model name, cached locally and refreshed every 24h. This resolves many real models (e.g. common Ollama tags) but can't know about provider-specific aliases (e.g. a custom gateway's internal codename for a model), and for locally-hosted models it reports the model's architectural max, not necessarily what your server is actually configured to allow.
4. **`bifrost.contextSizeOverrides` setting** — your own correction, keyed by exact model id (e.g. `"ollama/llama3.1"`) or provider prefix (e.g. `"ollama"`), value in tokens.
5. **A conservative default** (4096) if none of the above resolve — the model's tooltip in the picker will say so explicitly.

## Development

```sh
npm install
npm run compile   # or: npm run watch
```

Press `F5` in VS Code to launch an Extension Development Host with the extension loaded.

## Packaging

```sh
npx @vscode/vsce package
```

This produces a `.vsix` file. Install it via the Command Palette: **Extensions: Install from VSIX...**.
