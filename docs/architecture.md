# Endash One architecture

Derived from [vision.md](vision.md).

## Overview

Endash One is split into separate processes, so the interface, the agent engine, plugins and external agents can fail, restart and be updated independently.

```mermaid
flowchart TB
  subgraph Desktop app
    Shell[Electron shell]
    UI[Interface, React and Motion]
  end
  subgraph Backend process
    API[Client protocol, JSON-RPC over WebSocket]
    Core[Protected core]
    Runtime[Agent runtime]
    Memory[Memory engine]
    Others[Providers, usage, workspaces, plugins, MCP]
  end
  PluginHost[Plugin hosts]
  Harness[Harness workers, Claude Code and Codex]
  Remote[Future web and mobile clients]

  UI --> API
  Remote -.-> API
  API --> Runtime
  Runtime --> Core
  Runtime --> Memory
  Runtime --> Others
  Others --> PluginHost
  Others --> Harness
```

## Processes

1. **Electron shell.** Opens the window, starts the backend, handles native menus, tray and updates. It holds no product logic.
2. **Interface.** React and Motion running in the renderer. It is only a client of the backend, the same way web and mobile will be later.
3. **Backend.** A long-running Node process written in TypeScript. It owns all state and all agents, and keeps running when the window closes. It listens only on localhost and every client authenticates with a local token.
4. **Plugin hosts.** Each plugin's logic runs in its own isolated process, with only the permissions its manifest declares.
5. **Harness workers.** Claude Code, Codex and ACP agents run as child processes, one per agent that uses them.

## Backend modules

Every module talks to the others through typed interfaces, so any one of them can be rewritten without touching the rest.

| Module | Responsibility |
|---|---|
| Protected core | Permission modes and rules, the approval inbox, credentials, the global limits and the self-modification history. Only the interface can change it. |
| Agent runtime | The agent graph, delegation, lifecycle, scheduling, the agent loop for API agents, and the stop control. |
| Provider layer | One adapter per provider. API adapters speak to model APIs directly. Harness adapters drive Claude Code and Codex and translate their events. An ACP adapter connects any agent that speaks the Agent Client Protocol. |
| Context manager | Builds each agent's context, applies the compaction policy and loads tool guidance only when needed. |
| Memory engine | Files and the event log as source of truth, indexes, retrieval, and the secret filter. |
| Usage ledger | Records usage in each provider's own unit (plan window percentage with resets for subscriptions, money and tokens for API keys), tracks budgets per agent and task, in plan percentage or tokens, and raises warnings and the finish-now signal. |
| Workspace manager | Folders attached to agents, the worktree pool, sparse checkout, reflink copies, write serialization outside Git, and checkpoints. |
| Plugin manager | Installs, loads, isolates and updates plugins, themes and skills. |
| MCP hub | Connects to external MCP servers and serves Endash One's own MCP tools (memory, delegation) to harness agents. |
| Event bus | Every change becomes an event that is stored and streamed to clients. |
| Telemetry and feedback | Anonymous metrics with opt-out, and bug reports with logs and screenshots. |
| Importers | Read Claude Code, Codex and T3 Code data and generate `CLAUDE.md` and `AGENTS.md`. |

## State and events

All agent activity is stored as an append-only event log (agent created, task sent, tool used, usage recorded, result returned and so on). Current state is derived from it.

- The animated tree is just a live view of this stream, so every edge animation corresponds to a real event.
- Replaying past activity in the tree comes for free.
- Crashes lose nothing, since the backend rebuilds its state from the log on restart.

The event log and derived state are stored in SQLite, in WAL mode.

## Agent runtime

### Agent loop for API agents

Each turn the runtime builds the context, calls the model, runs the requested tools through the permission engine, records events and records usage. The built-in tools are file access, shell, delegate, ask parent, consult, memory, and finish.

### Harness agents

Claude Code runs through Anthropic's official Claude Agent SDK, and Codex through its own program. The harness adapter starts Claude Code or Codex with the agent's folder, passes the task, and translates the harness's JSON stream into Endash One events. Permissions are enforced through the harness's own settings and hooks, delegation and memory come in through Endash One's MCP server, and usage feeds the credit ledger.

### ACP agents

Any agent that speaks the Agent Client Protocol (ACP), such as OpenCode or Cursor's agent, connects through one generic ACP adapter instead of a new adapter per agent. These agents get the same treatment as harness agents, with a badge and the list of what degrades.

API providers go through the Vercel AI SDK, which already covers OpenAI, Anthropic, Google, OpenRouter and any OpenAI compatible API with one interface, including streaming, tool calls and token usage. Anything it does not cover is handled by passing provider-specific options through it, or by calling that provider's own API in a separate adapter exposed to agents as a tool.

## Memory engine

- Source of truth in `~/.endash/memory`, Markdown files with metadata plus an append-only memory event log.
- Indexes rebuilt from that source at any time.
- First version uses SQLite full-text search (FTS5). Semantic search comes next with embeddings stored in SQLite (sqlite-vec), then the entity graph.
- A retrieval pipeline runs several retrievers and ranks the results together, and new retrievers plug in.

## Self-modification

The app is split into two layers, which is what keeps the protected core out of the agent's reach.

1. **Base app.** The code that ships with each release, including the protected core. Read-only at runtime, and never edited by the agent.
2. **User layer.** A Git repository at `~/.endash/app` holding everything the agent and you can change (interface overrides, plugins, themes, skills, settings that are not part of the core). The base app loads it on top of itself.

Every change the agent makes is a commit in the user layer, approving a change moves the app to that commit, and rolling back checks out an earlier one. The interface reloads live when the user layer changes. Plugin processes restart on their own when their code changes.

When an official update changes something your user layer also changed, the agent tries to merge both. If they conflict, it shows you the conflict and you decide, and your version stays in effect until then.

## Files on disk

```text
~/.endash/
  app/          user layer (Git repository)
  memory/       memory source files and event log
  state/        SQLite databases (events, derived state, indexes)
  worktrees/    pool of reusable worktrees
  checkpoints/  snapshots for undo outside Git
  logs/
```

## Client protocol

The interface and future clients talk to the backend through JSON-RPC over WebSocket.

- Requests for actions (send a message, approve, stop, change settings).
- A subscription to the event stream that drives the tree, panels and inbox.
- The same protocol later serves web and mobile, with a separate authentication design for remote access.

## Code style

Object-oriented wherever it fits. Modules, services, adapters, stores and plugins are classes that implement typed interfaces and receive their dependencies through the constructor. Plain functions stay for small pure helpers, and React components stay functional.

No comments in the code. Names and types carry the meaning.

## Main libraries

- **Canvas.** React Flow, used only as the drawing layer. The agent tree lives in Endash One's own state, so the library can be replaced later. Nodes and edges are Endash One's own React components. GPU layers (`will-change: transform`) are turned on only for nodes that are animating, and motion sticks to transform and opacity.
- **Validation.** Zod, for the protocol, events and plugin manifests.
- **Database access.** Drizzle on top of SQLite.
- **Interface state.** Zustand.
- **Tests.** Vitest.

## Repository layout

A pnpm monorepo.

```text
apps/desktop        Electron shell and interface
packages/backend    backend process
packages/protocol   shared types for the client protocol and events
packages/ui         interface components and the animation system
packages/plugin-sdk API for plugin authors
```

## Build order

The first version is built as one application, in layers, each one on top of the previous.

1. **Base.** The monorepo, dependencies, the Electron shell, the backend process, the client protocol, the event log in SQLite, and the protected core.
2. **Extensible core.** The extension points, typed contracts, the plugin manager, the plugin SDK, themes and skills. It comes before the AI layer, so agents, tools and providers are built on it.
3. **AI.** Provider connections by API key (Vercel AI SDK) and by subscription (Claude Code, Codex, ACP), studying how T3 Code handles harnesses. On top of them the agent runtime, delegation, context and compaction, memory, credits, permissions, workspaces and MCP.
4. **Interface.** The canvas and agent tree, side panel, composer, approval inbox, animations and everything else defined in the vision.

The whole first version is written first, then reviewed as a whole, and only then tested.
