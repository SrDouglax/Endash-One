# Antigravity CLI on Linux

Checked 2026-12-18 against Google documentation and the installed `agy` 1.5.32. Only help, version, authentication status, model list and quota commands were inspected. No prompts or sign-in were needed.

## Installation and account

- Google's [Linux installer](https://antigravity.google/cli/install.sh) downloads the platform release, checks SHA-512 and installs to `~/.local/bin/agy`. Use `agy update` for upgrades. The installer also advertises automatic updates. `agy install` configures the shell after download.
- [CLI commands](https://antigravity.google/docs/cli/reference/) include `agy --version`, `agy login` and `agy login --status` (exit 0 signed in, 1 signed out). Ignore account text. Google documents [Linux Secret Service](https://antigravity.google/docs/install/) for local sign-in. Keep credentials in the official runtime.
- `agy models` returned tab-separated IDs and display names. Prefer the session's model choices for ACP, since effort variants can be grouped differently.
- [Quota reporting](https://antigravity.google/docs/cli/commands/usage/) supports `agy usage --json` from 1.5.22. Observed `command.data.groups[].buckets[]` with `id`, `window`, `remaining_fraction` and optional `reset_time`. Preserve each bucket, including separate Gemini and third-party model groups. Convert the fraction to percent used. Weekly and five-hour windows can have different resets. Missing or count-only data cannot establish a percentage. Quota changes reflect the entire account, including other concurrent clients.

## Integration

[Headless mode](https://antigravity.google/docs/cli/headless/) supports JSON and streamed JSON. [ACP](https://antigravity.google/docs/cli/acp/) provides bidirectional JSON-RPC over stdio, including streamed updates, cancellation and permission requests. Use `agy acp --sandbox`, select the [session model and default mode](https://antigravity.google/docs/ide/extensions/acp/) and never bypass permission prompts. Existing CLI policy can decide actions before the client sees them. Keep outer isolation and advertise limited guarantees. Pass the Endash MCP server in the session when HTTP MCP is advertised. The CLI also has persistent `agy mcp` commands and an IDE port option. Endash need not edit global settings.

Google's [third-party usage guidance](https://antigravity.google/docs/faq/) allows wrapping the official harness via ACP or headless mode and using it as a subagent. Keep its own loop intact. Direct token reuse, proxying raw inference, bypassing runtime controls and sharing individual plans are prohibited. The [SDK authentication options](https://antigravity.google/docs/install/) differ from a personal CLI subscription.

[T3 Code's provider](https://github.com/pingdotgg/t3code/tree/00a98a03cbb25d5e336efd5bb7955aa736b5c44f/apps/server/src/provider) probes the version and ACP support, uses [session configuration for model selection](https://github.com/pingdotgg/t3code/blob/00a98a03cbb25d5e336efd5bb7955aa736b5c44f/apps/server/src/provider/acp/AntigravityAcpSupport.ts) and has an ACP sign-in flow. Endash uses the standalone login and quota commands, avoiding private session databases. No T3 code was copied.

## Endash profile

The harness gets its own private home inside Bubblewrap. The CLI owns its sign-in state. Endash runs `agy login --no-browser` in a terminal after approval, then checks status in that same profile. A host desktop login is separate. Sharing the desktop session bus or the host configuration would expose unrelated secrets. Persistence of a real login without a desktop keyring and live ACP behavior remain unverified.
