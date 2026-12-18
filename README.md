<p align="center">
  <img src="docs/brand/logo.svg" width="72" height="72" alt="Endash One logo">
</p>

<h1 align="center">Endash One</h1>

<p align="center">
  One place to talk to an agent that runs a whole team of agents for you.
  <br>
  <a href="https://github.com/SrDouglax/Endash-One/releases/latest"><strong>Download for Linux</strong></a>
  ·
  <a href="docs/vision.md">Vision</a>
  ·
  <a href="docs/architecture.md">Architecture</a>
  ·
  <a href="docs/design.md">Design</a>
</p>

<p align="center">
  <img src="docs/screenshots/canvas-dark.png" alt="The Endash One canvas with the main agent delegating to three subagents">
</p>

## Why

Most agent apps give you a list of threads, and every task starts from zero. Endash One has no threads. You talk to one main agent, and it splits the work into subagents that you can watch, steer and talk to on a canvas.

Each subagent can run on a different model, work in its own folder and delegate further, always with less access, less depth and less budget than its parent.

## What you get

- **A live canvas of agents.** Every agent is a node. Ropes show who delegated to whom, and they move when agents hand off tasks, ask questions, consult each other or return results.
- **Mix models freely.** A strong model for the main agent, cheaper ones for subagents, and you or the parent can switch any child's model later.
- **Bring the tools you already pay for.** Endash One drives Claude Code, Codex, OpenCode and Antigravity CLI through your existing subscriptions, or calls OpenAI, Anthropic, Google and OpenRouter with your own keys.
- **Budgets that hold.** Give each agent a token budget or a share of your plan, and a child can never spend past its parent.
- **Permissions as notifications.** Agents read freely and ask before writing, running commands or going online. Approvals arrive as a stack you can clear without leaving the canvas.
- **Folders instead of projects.** Attach a folder to a subagent and that is where it works. Parallel writers get their own light Git worktree.
- **Memory, skills and MCP.** Agents remember across sessions, load skills, and use your MCP servers.
- **Stays up to date.** The app checks GitHub Releases in the background and offers a one click restart when a new version is ready.

<p align="center">
  <img src="docs/screenshots/panel-light.png" alt="The side panel showing the main agent's conversation and its delegated tasks">
</p>

## Install

Endash One is Linux first.

1. Download the latest `Endash-One-*.AppImage` from [Releases](https://github.com/SrDouglax/Endash-One/releases/latest).
2. Make it executable and run it.

```bash
chmod +x Endash-One-*.AppImage
./Endash-One-*.AppImage
```

The first run walks you through choosing a language, connecting providers and setting permissions. Updates download on their own, and the top bar shows **Restart to update** when one is ready.

## Develop

You need Node 24.14 or newer and pnpm 12.

```bash
pnpm install
pnpm dev
```

`pnpm dev` builds the backend and opens the desktop app with hot reload. Other useful commands are below.

| Command | What it does |
| --- | --- |
| `pnpm typecheck` | Type checks every package |
| `pnpm test` | Builds the backend and runs the test suite |
| `pnpm --filter @endash/ui dev` | Opens the UI playground in the browser with mock agents |
| `pnpm --filter @endash/desktop package` | Builds an AppImage into `apps/desktop/release` |

## Release

Push a version tag and GitHub Actions builds the AppImage and publishes it as a release. Installed apps pick it up on their next check.

```bash
git tag v0.2.0
git push origin v0.2.0
```

## Project layout

| Path | Contents |
| --- | --- |
| `apps/desktop` | Electron shell, window, tray and updater |
| `packages/backend` | Agents, providers, sandbox, budgets, memory and storage, run in a utility process |
| `packages/protocol` | The JSON-RPC contract between the backend and the interface |
| `packages/ui` | The React interface, canvas and playground |
| `packages/plugin-sdk` | Types for plugins that add providers, tools, themes and more |
| `docs` | Vision, architecture, design language and research notes |

## Status

Endash One is in early development. Expect rough edges, and expect things to change quickly.
