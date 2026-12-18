# Endash One

Product vision, recorded on 2026-12-17 from a spoken description. This is still a draft and will grow as decisions are made.

## What it is

Endash One is an agentic workspace, in the same family as Claude Code, Codex and T3 Code. You talk to an agent that works for you on your computer and in your projects.

The ambition is to be the one place where you do everything, for work and for life, with the help of an agent.

## The key difference

There is no thread list and no starting over. Instead of opening a new conversation for each task, there is one place where you talk to the main agent, which is the default entry point for everything.

"No threads" is a rule of the experience, not of the architecture. Under the hood the work is still split into internal scopes, per agent and per task, so tasks stay isolated, can run in parallel and can be resumed.

## Agents

### The main agent

The app is designed around talking to the main agent, and that is the intended way to use it. Specific tasks are delegated to other agents. You can still talk to any other agent directly in its side panel, or create one on the canvas and talk to it there.

### Nested delegation

Any agent can delegate to another one, and when it does it chooses the model of the new agent and how deep the delegation can go. For example, the agent working on a given folder delegates to an Opus agent and decides whether that agent may create its own subagents, and how many layers below it are allowed.

Each agent can use a different model, for example a strong model for the main agent and a cheaper one for subagents.

A child never exceeds its parent. Its permissions, delegation depth and budget are always at most what its parent has. The permission mode is set per agent, capped by the parent's.

### Folders instead of projects

There is no separate project system. A subagent can have a specific folder attached to it, and that folder is where it works. Organizing work by project simply means having a subagent with that project's folder.

- By default, a subagent sits under its parent in the tree and works in the parent's folder.
- An agent can delegate to a different folder only if that folder is inside its own. A subagent's folder can narrow down, never move up or sideways.

### Agent lifecycle

Agents never disappear on their own.

- When a subagent finishes, its answer goes to the agent above it. That parent also gets a notice that the subagent still exists and should be deleted if it will not be used again. Until the parent deletes it, the parent can use it again at any time. This notice arrives together with the subagent's answer, instead of living in the general prompt.
- Agents you create yourself on the canvas stay until you delete them.
- You can also delete any subagent manually, wherever it is in the tree.

As a general principle, anything the agents can do on their own, you can also do by hand.

### Stopping agents

- Every agent has a stop control, and there is a "stop all".
- Stopping interrupts the agent's current turn, like pressing Esc in Claude Code. The agent and its context stay, ready to continue.
- Only you stop an agent this way. The app itself never does.
- The global limit pause applies to all agents at once.

### Parallel work in the same repository

Agents that write in parallel inside a Git repository each work in their own Git worktree, made light.

- **Sparse checkout.** A worktree only contains the subfolder the agent works in, not the whole repository.
- **Shared dependencies.** pnpm keeps packages in one central store and links them, so a worktree's `node_modules` takes almost no space and installs fast.
- **Reused worktrees.** A small pool of worktrees is kept and switched to a new branch for each task, instead of being created and deleted every time, so only changed files are rewritten.
- **Reflink copies.** On file systems that support it (Btrfs, XFS), copies share disk space until a file changes, so there is almost no extra writing.

Merging the work back is proposed to you for approval. Outside Git, writes to the same folder happen one at a time.

## Dynamic context

The agent manages its own context. When it notices something is no longer needed, it can

- compact that part of the context, or
- save what matters somewhere else and drop that part of the context.

This lets the single conversation go on indefinitely without the context filling up or getting polluted.

The same care applies to instructions. Not everything belongs in the general context. Detailed guidance lives where it is used, such as in the description of the tool that needs it or in a skill, and only enters the context when the agent actually reaches for it.

### How compaction works

The compaction policy belongs to the backend and is deterministic. It sets the thresholds and only compacts the older part of the history, keeping the recent part stable, because rewriting the middle of the history breaks the providers' prompt cache and raises cost and latency.

1. When you send a task, the agent receives the prior context and reasons about it, noticing for example that you started something new.
2. The context carries a notice when it gets close to the limit, asking the agent to compact when it can.
3. The agent calls the compaction tool when it judges the moment is right, within the backend's rules.
4. Compaction always saves what was removed, so nothing is lost.

Compaction triggers at about 70% of the context window, and also when you switch subject or task, which is the natural moment. Only the older part is compacted, the last turns stay intact to keep the cache. The original conversation goes to memory, replaced by a summary with a link to it.

## Nothing is lost

The agent must never lose anything it has done or still has to do. The promise is not that everything stays in context forever, but that everything is recoverable. Everything that leaves the context is stored in memory, in a specific folder structure. This structure needs a lot of care, since the whole product depends on it, so its minimal design comes before the rest of the build.

The memory needs

- an index and search, so the agent finds what it saved,
- deduplication and a way to resolve contradictions and outdated facts,
- expiration where it makes sense,
- a filter so secrets (tokens, passwords) that passed through the context are never stored.

Memory lives in one central folder of the app (for example `~/.endash`), not scattered across folders. Keeping it central makes it easier to index, search and improve the whole system later, for example with RAG.

### Memory engine

A robust memory engine, fast and indexable, built to grow into more complex capabilities later without a rewrite.

- It is its own subsystem behind a stable interface (write, search, recall, forget), so storage and retrieval strategies can be swapped or added without touching the agents.
- Source of truth is plain files in the central folder, Markdown with metadata, plus an append-only log of every memory event. Every index can be rebuilt from that source, so new kinds of index never require redoing what exists.
- Indexes start with full-text search and grow into semantic search (embeddings), a graph of entities and relations, and recency and importance scores.
- Retrieval combines several strategies (keyword, semantic, graph, recency) and ranks the results together, and new strategies plug in.
- Schemas are versioned with migrations, so the format can evolve safely.

### Compatibility with other agents

You should be able to bring skills, instructions and memory from other agents into Endash One, and migrating should be simple. The first tools to support for import are Claude Code, Codex and T3 Code. Import is one way, plus generated files. The app reads and, when it makes sense, generates the files other agents expect inside each agent's folder, such as `CLAUDE.md` and `AGENTS.md`. Research on their local formats is in the appendix.

## Interface

The detailed visual and interaction rules live in [design.md](design.md).

The main view is a canvas, like Miro but with agents. Its default layout is an agent tree that flows from top to bottom.

- The main agent sits at the top.
- Below it are its subagents, usually one per folder you work in.
- Each branch can be collapsed, minimized or expanded.

The main agent always has its composer right on the canvas, the message box with attachments and the other input controls, so you can talk to it without opening the side panel.

### Working directly on the canvas

- Right-click anywhere on the canvas to create a subagent there.
- You can talk to that agent directly. Its conversation stays until you delete it.
- You can connect agents to each other, like linking items on a real canvas.
- An agent created on the canvas is a child of the node you right-clicked, or of the main agent if you clicked on empty space, and it inherits that parent's defaults (model, budget, permissions, folder).
- A connection lets one agent consult another, ask and get an answer, but not command it. The agent that asks pays for the answer.
- A parent can connect two of its own subagents so they talk to each other. Harness agents create subagents only through Endash, never through their own built-in subagents, so every agent shows on the canvas.

In practice the tree is a graph, since an agent can also consult an agent in another branch. The top-to-bottom tree stays as the main layout, with branches that collapse and group, and cross links drawn on top of it.

### Following delegated work in the tree

The tree is where you follow what was delegated to other agents.

- The edges between agents are animated. Each type of action, such as creating an agent or sending it a task, has its own color and its own way of moving along the line, so you can see at a glance that one agent sent something to another.
- The starting set of action types is create agent, send task, return result, ask the parent a question, and consult an agent in another branch. The set will grow as the product evolves.
- Colors, shapes and motion per action type are decided in the prototype, with a neutral palette of at most five colors and a distinct shape per action.
- The tree shows that an action happened, not its content.
- Clicking an agent opens a side panel on the right with its full context and information, including what it received and sent. You can also talk to that agent from its panel.

### Visual style

- The default theme is very minimal, in light and dark versions, following the system setting by default.
- Everything is animated, with short, purposeful motion that shows state, never decoration. Motion is what sets the interface apart, and the result must look beautiful and professional.
- Providers and external services (Claude, OpenAI, Google, OpenRouter, MCP servers and others) are shown with their official icons, taken from their brand kits and used as their guidelines allow, never with imitations drawn by us.
- The palette is neutral. Color is used sparingly, mainly where it carries meaning, such as the action types in the tree.

Accessibility comes built in.

- A reduced motion mode, which also follows the system setting and replaces motion with simple fades.
- Action types are told apart by shape and icon as well as color, never by color alone.

## Model providers

A settings area lets you connect model providers in two ways.

- **Subscriptions.** Connect the main subscription-based services, Claude (through Claude Code), ChatGPT (through Codex) and Gemini (through Antigravity CLI). Endash One never reuses subscription credentials directly. It runs each provider's own official, unmodified harness under the hood, the same approach T3 Code uses, because the providers' terms forbid using subscription logins from third-party apps. Gemini by API key comes in through the Google API directly. Gemini CLI is not supported, since Google stopped serving personal accounts through it and moved them to Antigravity CLI.
- **API keys.** Use OpenRouter, OpenCode, or each provider's own API.

### Setting up providers

Connecting a provider should feel automatic, in the spirit of T3 Code.

- **Detection.** The app finds installed harnesses (Claude Code, Codex, Antigravity CLI and ACP agents such as OpenCode) on its own, with their version and whether you are logged in, using each tool's official status commands and never reading their credential files.
- **Install and update.** When a harness is missing or outdated, the app offers to install or update it through its official installer. Your click is the approval, so nothing else asks again.
- **Login.** Signing in runs each harness's own official login flow.
- **Model catalog.** Models are discovered from each provider (the provider APIs, OpenRouter's catalog, and the models each harness reports), with names, context size, capabilities and prices, cached, refreshed periodically and on demand, and searchable when you pick a model.
- **Health.** Each provider shows whether it is ready, needs login, needs an update or is unreachable.

### Guarantees on subscription harnesses

Claude Code and Codex run as workers with their own loop, tools, compaction and memory. Endash One enforces from the outside what it can.

- Permissions through each harness's own permission settings and hooks.
- Plan usage percentage and reset times as each harness reports them.
- Delegation and memory offered to them as MCP tools served by Endash One.
- Compaction is left to the harness.

The interface marks these agents with a badge such as "via Claude Code" and lists what degrades in that mode. Agents on API keys get every guarantee.

## Usage and budgets

There is no app currency. Usage is shown in the unit the person actually pays in, so they always know what they are spending.

- **Subscriptions (Claude Code, Codex and other plans).** Usage is the percentage of the plan used in the current usage window, as the provider reports it, with when the window resets. Windows follow the provider: a scheduled reset, or an unscheduled one, such as OpenAI resetting limits without notice, simply starts a new window. When a plan has more than one window (for example a short one and a weekly one), each is shown.
- **API keys.** Usage is the money spent, in US dollars, from the cost the provider reports, or from tokens and the price table when it reports none, marked as an estimate.
- **No data from the provider.** Show turns and time instead of inventing a number.

**Global limits.** There are no limits by default. You can set, in the protected core, a maximum percentage of each plan's window and a maximum amount of money per day or month for API keys. You get a warning at 80%, and at the limit the app pauses and asks for your confirmation.

**Budget per delegation.** When an agent delegates, it can give the subagent a budget in the unit of the subagent's provider: a percentage of the plan's window for a subscription, or a number of tokens, input plus output, for an API key, picking from presets within defaults you set (small, medium and large, by default 10%, 25% and 50% of the plan's window for subscriptions and 200 thousand, 1 million and 5 million tokens for API keys), or no limit of its own, which lets the child use whatever its parent has left. A child never gets more than its parent's remaining budget in that unit; where the parent has no budget in that unit, only the global limits apply. A budget is granted per task, and what is left returns to the parent when each task finishes.

**In the tree.** Each node shows what it is spending, as a percentage of the plan or as money, going up as it works.

**Running out, without ever forcing a stop.** The app never terminates an agent by force.

1. Near the end, the agent gets a warning that its budget is running out. It can ask its parent for more, with a short reason and what is left to do.
2. When it runs out, the parent agent decides. It receives what the child spent, what it has done and what it still needs, and either grants more from its own remaining budget (within its limits and the global limits) or tells the child to finish. The child holds new heavy actions while it waits. If the parent does not answer in time, or has nothing left to give, the child is told to finish now and wraps up on its own with a final answer. You can always grant more or end it yourself from the node.
3. If it keeps going past a small tolerance after being told to finish, the app still does not stop it. It only blocks new heavy actions (delegating, writing, running commands), lets the final answer through, and marks the node as over budget so you or the parent decide.

**Agents understand their budget.** The explanation lives in the delegation tool itself, so it only enters the context when the agent is about to delegate. It explains what a percentage of a plan window and a token budget mean, how much typical actions use, and how the budget it gives or receives affects the depth and quality of the result.

## Permissions and safety

The agent can act anywhere on your system, so permission modes decide what needs your approval.

Approvals are only for what agents want to do. Anything you start yourself, such as installing or updating a provider, signing in or merging work back, runs on your click and never asks again.

1. **Ask for everything**, unless you allow it.
2. **Read freely, ask to write** (default). Reading is free. Writing files, running commands and network access need approval.
3. **Free inside the agent's folder**, ask outside it.
4. **Full access.** Everything is allowed. Selecting it shows a warning about the risks.

On top of the modes, fine-grained rules work like in Claude Code, with allow, ask and deny rules per folder, per command prefix and per domain, evaluated before the general mode. The first version only has a simple allow list.

Sensitive paths need approval even to read, in every mode except full access. The default list, which you can edit, includes `~/.ssh`, `~/.aws`, `~/.gnupg`, `.env` files, password managers and browser profiles.

Approval requests from all agents arrive in a single approval inbox, which highlights the requesting node in the tree.

### Protected core

The protected core is the part of the app that keeps you in control. It holds

- permissions,
- the change history and rollback,
- credentials,
- the global limits.

The agent never changes the protected core, in any mode, including full access. It can only suggest a change, and you apply it yourself with a control in the interface. This way a prompt injection cannot use an approval request to gain permissions.

## Extensibility and plugins

Extensibility is a core principle, in both the interface and the backend.

- The theme must be very easy to swap.
- Features can be turned on, turned off and changed so the app works exactly the way you want.
- Tools, skills and the rest of the system can be added, swapped and removed independently.

Themes are just themes and skills are just skills, plain files the app reads. A theme is a file of design tokens (colors, fonts, spacing) that turns into CSS. Skills follow the Agent Skills format (a folder with a `SKILL.md`), which Claude Code and Codex already use, so compatibility comes for free. Installing either is copying the folder, or asking the agent. Plugins are the things you add to the app, code that runs inside it and adds features, panels, tools and behaviors.

A plugin is a TypeScript package with a manifest that declares the permissions it needs. Its interface part runs in the app, its logic runs isolated in a separate process, and tools can be MCP servers. One or two built-in features, such as the side panel, are built as plugins from the start to prove the API.

MCP is supported from the start. You can connect MCP servers as tools for any agent and import MCP configuration from Claude Code and Codex. Endash One also serves its own MCP tools (memory, delegation), which is how agents on subscription harnesses reach them.

The plugin system is not an optional add-on for later. It is how the system works, part of the foundation from the start, so its API, isolation and permissions are designed together with the backend.

### The agent modifies its own app

The agent can change the system it runs in. If you ask for a new feature, it adds it to the app itself. It edits what it needs within the safety rules below, and every change is recorded in a history that works like Git commits, so any earlier point can be restored.

1. The agent makes the change and proposes it.
2. The permission mode decides what happens next, since changing the app counts as writing. By default it asks for your approval. In full access the agent applies changes automatically, including creating and installing plugins, as long as it does not touch the protected core.
3. Once approved, the app points to that latest change, like moving to a new commit.
4. If something goes wrong, you go back to any previous point in the history.

Safety rules for self-modification.

- The agent never changes the protected core. It can only suggest changes, which you apply yourself, as described in Permissions and safety.
- Rolling back code does not roll back data, so data migrations are versioned too and can be reversed.

### Undoing changes to your files

Inside a Git repository, worktrees already cover undo, since a task's branch can simply be discarded. Checkpoints taken before each write cover the rest.

- Folders without Git.
- Files outside the agent's folder, which the agent can reach in full access.
- Stepping back a single change inside a worktree without discarding everything.

The memory folder is also versioned internally.
- At first, the agent only modifies the interface layer of the app, themes, skills and plugins, not the protected core.
- The app's own code is never treated as an agent's folder, so mode 3 never frees changes to the app.

## Data, feedback and license

- Endash One runs fully local, with no account.
- It sends anonymous usage metrics, on by default, and you can turn them off.
- A bug report control is always available. You can attach logs and a screenshot and send them, so problems can be fixed.
- The code is open source under the Apache 2.0 license.

## Platforms

Endash One starts on desktop and grows to other platforms.

- The first version targets Linux desktop only.
- Web, Windows and mobile come later.
- Mac has the lowest priority, since building for it requires access to a Mac machine.

Web and mobile are remote clients. They connect to the main Endash One running on your own machine instead of running the agent themselves. That remote connection changes the security model (authentication, exposing the machine over the network), so it gets its own design before it ships.

The backend runs as a local process exposing a protocol (for example JSON-RPC over WebSocket). The desktop app is one client, and web and mobile later become other clients of the same process. This is the most important architecture decision.

The architecture must keep these future platforms easy, so the first version cannot lock the product into a single platform. Not every platform needs to use the same technology, but building a new app for a new platform must be easy.

## Technology

Endash One is built with Electron, TypeScript and React, with the Motion library for animation.

Why Electron instead of Tauri.

- **Changes apply fast.** Endash One is meant to be modified constantly, by you and by the agent. With a TypeScript backend, backend changes apply in seconds without compiling, and the interface reloads live. With Tauri every backend change in Rust means recompiling and reopening the app.
- **Same rendering everywhere.** Electron ships its own Chromium, so heavy animation behaves the same on every system. On Linux, Tauri depends on WebKitGTK, which has known problems with heavy animation, GPU drivers and Wayland.
- **Proven for this kind of app.** VS Code, Cursor, the Claude desktop app and T3 Code are Electron apps.

The cost is a heavier app, roughly 100 MB more on disk and more memory. Speed of delivery and ease of change matter more here. Performance-critical parts can move to Rust later as native modules if needed, without changing the rest.

## First version

The first version proves the core idea on Linux desktop.

- The agent tree works, with its animations.
- Through the main agent alone, you can get anything done, anywhere on your system, not only inside one folder.
- Memory works, so nothing the agent did or still has to do is lost.
- The main agent delegates to subagents and you follow them in the tree.

Not in the first version are web, Windows, mobile and Mac.

## Identity

The name is Endash One, provisional until a trademark check.

- **Endash** is the en dash, the short dash of punctuation. It is a simple, minimal mark from everyday grammar, and it nods to AI, since dashes are the punctuation AI text is known for.
- **One** stands for the single main agent you talk to.

The logo is a solid O, for One, with an en dash cut out of it as negative space. The dash has its ends cut on a diagonal, so it reads as a typographic mark and not a plain bar. See [brand/logo.svg](brand/logo.svg).

The same single line is also the status indicator. Instead of three dots for "thinking", the line animates in different, specific ways depending on what the agent is doing, so each state has its own motion. The starting states are idle, thinking, using a tool, waiting for you, delegating, finishing, done, error and over budget, with each animation defined in the prototype.

## Still to check

- **Terms for Claude Code and Codex.** Read the current Anthropic and OpenAI terms and confirm that running their official harnesses under a subscription inside Endash One is allowed, before building on it.
- **Trademark, domain and package name.** Search "Endash" at INPI and USPTO, check whether the `endash.one` domain is free, and check the package name on npm.
- **Codex usage on a subscription.** Run `codex exec --json` logged in with ChatGPT and check whether `turn.completed` reports tokens.

## Appendix

### Local formats of other agents

As checked on a real Linux install.

- **Claude Code.** Plain files under `~/.claude` and each project, such as `CLAUDE.md`, skills folders and memory files in Markdown.
- **Codex.** Under `~/.codex`. Instructions in `AGENTS.md`, settings in `config.toml`, a `skills` folder, a `memories` folder in Markdown, and sessions saved as JSONL by date, plus SQLite files for internal state.
- **T3 Code.** An Electron app that runs Claude Code and Codex under the hood, so skills and memory already live in their folders. Its own data is in `~/.t3/userdata`, with JSON settings, keybindings, themes, and a SQLite database (`statev2.sqlite`) holding the conversation history as an event log.

Text-based files (instructions, skills, memories) are easy to import. Session history and the SQLite databases are internal formats that may change between versions, so those importers need to be versioned and tested against each release.

### Reference projects

T3 Code is open source under the MIT license and solves many of the same provider connection problems. It is a reference to study and build something similar, not code to copy.

### Why not Ellipsis

The project started as Ellipsis (the three dots). That name is already taken in this exact space, by a Y Combinator startup at ellipsis.dev running managed coding agents, and ellipsis.ai is registered. Emdash, the first alternative, is also taken by a direct competitor, an open-source desktop app that runs Claude Code, Codex and other coding agents in parallel. Endash One is close enough to Emdash that the trademark check matters before investing in the brand.
