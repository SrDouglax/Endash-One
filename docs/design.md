# Endash One design

The visual and interaction rules of the interface. It complements [vision.md](vision.md), which explains what the product does, and [architecture.md](architecture.md), which explains how it is built.

## Direction

Swiss grotesque. The interface takes its character from Swiss poster design, not from the usual look of AI apps.

- **Type does the work.** A wide grotesque (Archivo at its expanded width) for agent names, titles and the wordmark, and the same family at normal width for everything else. Big, confident, tight sizes, with a clear scale and no decoration.
- **Black and white, high contrast.** The neutral palette is close to black and white. The light theme sits on a soft gray canvas, never a glaring white page, with white kept for the surfaces that rise above it. Color appears only where it means something (action types, states, warnings).
- **Solid blocks instead of soft cards.** The main agent is the largest and brightest block on the canvas, one step above the subagents in both themes, never an inverted black slab. Subagents are square, flat blocks with a fine border, never rounded cards. Few borders, no shadows, small or no corner radius.
- **Grid and alignment.** Everything sits on a strict grid with generous space, flush left, like a poster.
- **The header** is the wordmark "One" next to the logo, usage as plain figures (each plan as a percentage with its reset time, and API spending as money), and no approval control, since approvals arrive as notifications. No pills, no chips, and no border or divider under the header.
- Dark mode inverts the same system, it does not change its character.

## Principles

- **Minimal.** The default theme is very minimal. The canvas and the agents are the content, and everything else stays out of the way.
- **Neutral.** The palette is neutral. Color is rare and always carries meaning, mainly the action types in the tree.
- **Alive.** Everything is animated, with short, purposeful motion that shows state, never decoration. Motion is what sets the interface apart, and it must look beautiful and professional.
- **Yours.** Every visual decision is a design token, so themes can replace any of it.

## Layout

- The main view is a canvas, like Miro but with agents.
- The default layout is an agent tree flowing from top to bottom, with the main agent at the top and its subagents below, usually one per folder.
- Branches can be collapsed, minimized or expanded. Cross links between branches are drawn on top of the tree.
- The main agent's composer (message box, attachments, input controls) always sits on the canvas.
- Clicking an agent opens a side panel on the right with its full context, what it received and sent, and a composer to talk to it.
- The conversation reads like a chat. Your messages sit on the right in a filled block, and the agent's replies to you are left aligned prose, rendered from Markdown as they stream in. Exchanges with other agents and system events (approvals, stops) are compact lines with an icon and a title. There is no filter. Earlier messages load on their own as you scroll up, and the panel follows new text while you are at the bottom. The panel has its own fill, a step away from the canvas, and its fields and controls sit one step lighter in dark mode (white in light mode).
- Approval requests appear right away as notifications, not in the header. Each one is a card stacked in a corner of the canvas with the agent, what it wants to do, and approve and deny buttons, and it highlights the requesting node in the tree. They stay until answered, since they need an answer, and when several pile up they collapse into a stack you can expand. When the window is not focused, the system also shows a native notification. Answered requests stay in a history you can open from the side panel.

### Tree shape

Sketch in [sketches/agent-tree.png](sketches/agent-tree.png).

- The main agent is a wide node at the top, with its name and status line, and its composer built into the node itself.
- Its direct subagents fan out below it on soft curved edges.
- Deeper levels do not keep spreading sideways. A node's children stack vertically below it, indented, hanging from a straight rail on the left with short elbow connectors, like an outline.
- Where there is room, a node's children can also stack in a column to its right.
- Nodes size to their content, so a busy agent is larger than an idle one.
- The main agent is anchored. It never moves when subagents appear, move, grow, collapse or disappear. The layout grows out from it, and only the subagents shift. When its own content grows, for example a longer message or attachments in its composer, the card grows upward, keeping its bottom edge and the edges to its subagents in place.

### Window and header

- The window has no system title bar. Endash One draws its own header, which is the app's top bar.
- The header is a drag region for moving the window, and a double click maximizes or restores it.
- The window controls (minimize, maximize, close) are drawn by the app in its own style, follow the theme, and work with the keyboard and screen readers.

### Onboarding

The first launch walks you through a short setup, one step per screen, with the en dash animating between steps. Every step can be skipped, the progress is saved if you close the app, and the whole flow can be opened again from settings.

1. **Welcome.** What Endash One is, in one sentence, and the language.
2. **Providers.** The detected harnesses (Claude Code, Codex, ACP agents) with their health, a button to log in, install or update each one, and fields for API keys. Continuing needs at least one ready provider, or an explicit skip.
3. **Main agent.** The model for the main agent, picked from the catalog of the ready providers.
4. **Permissions.** The four modes explained in plain words, with the default (read freely, ask to write) preselected and the risk warning on full access.
5. **Import.** What can be brought in from Claude Code, Codex and T3 Code, with a preview and a choice of what to import.
6. **Privacy.** Anonymous metrics, on by default, with the switch to turn them off.

The flow ends on the canvas, with the main agent ready and the composer focused.

## Agent nodes

Each node shows, at a glance,
- the agent's name and model,
- the provider's official icon,
- a badge when it runs through a subscription harness or ACP ("via Claude Code"),
- its state, through the status line,
- what it is spending, as a percentage of its plan or as money, and an over budget mark when its budget runs out,
- its attached folder, when it has one,
- its latest reply to you, as plain text. The main block shows up to four lines and follows the end of the text while the agent writes. Subagents show one line.

Everything else stays in the side panel, not on the node.

## Edges and action types

Edges between agents are animated. Each action type has its own color, shape, icon and way of moving along the line.

| Action | Direction |
|---|---|
| Create agent | Parent to child |
| Send task | Parent to child |
| Return result | Child to parent |
| Ask the parent | Child to parent |
| Consult another branch | Across branches |

- The motion of each action follows the same rope rule. The edge is always one single continuous line that can bend, wave, ripple, tighten, slacken, coil or draw itself along the path, never split into pieces, dashes or dots.
- The tree shows that an action happened, not its content.
- At most five colors in the action palette, each action also told apart by shape and icon, never by color alone.
- The exact colors, shapes and motion are decided in the prototype.
- The set of action types grows as the product evolves.

## The status line

The logo is a solid O with the en dash cut out of it, its ends cut on a diagonal ([brand/logo.svg](brand/logo.svg)). It is used for the app icon, the header and anywhere the brand appears. The dash on its own is the status indicator. Instead of three dots, the single line animates in a specific way for each state.

| State | Meaning |
|---|---|
| Idle | Waiting for a task |
| Thinking | Reasoning before acting |
| Using a tool | Running a tool or command |
| Waiting for you | Needs your answer or approval |
| Delegating | Creating or briefing a subagent |
| Finishing | Told to finish now, wrapping up |
| Done | Task returned |
| Error | Something failed |
| Over budget | Its budget ran out |

The line is free to change shape, but it is always one single continuous line, like a rope. It can bend, wave, curl, coil, tighten, slacken, stretch or shrink, never split into pieces, dashes or dots, and it starts from and returns to the straight idle dash. Each animation is defined in the prototype.

## Motion

- Motion has a job, which is to show where something came from and went, confirm that an action happened, or show hierarchy.
- Never linear. Ease out for entrances, ease in for exits, ease in out for changes in place, springs for anything you drag or touch.
- Durations of 100 to 200 ms for micro interactions, 200 to 350 ms for components, 300 to 500 ms for large layout changes.
- Animate only transform and opacity. GPU layers (`will-change: transform`) are turned on only for nodes that are animating and removed afterwards.
- Motion never blocks interaction and can be interrupted at any time.
- Built with the Motion library.

- Every action answers with deliberate motion: presses, toggles, selections, opening and closing, adding and removing, state changes and transitions between screens. Nothing appears or disappears without a transition.
- The onboarding is a brand moment and gets the most care: a choreographed entrance of the logo and title, steps that hand over to each other with shared elements instead of a plain swap, controls that settle with a small spring, and a finish that flows into the canvas and the main agent.
- Motion is never decoration for its own sake, never linear, animates transform and opacity, and is reduced to simple fades when the system asks for reduced motion.

### On the canvas

- A new subagent grows out of its rope. The rope draws itself from the parent, and the child starts at half size, back along the rope toward the parent, and settles into its slot as the rope tip arrives.
- Collapsing a branch pulls the children back along their ropes while they shrink and fade, and the ropes retract into the parent. Expanding plays it the other way, with each rope drawing a moment before its child and a short stagger between siblings. Links between siblings fade out first and come back last.
- Pressing a node compresses it slightly and it springs back on release. Picking a node up lifts it above everything around it, and on drop it settles with a soft spring and stays on top until it lands.
- Hover steps a node's border up one level. Selection lands a ring on the node that starts a little larger and contracts onto it, and the ring fades out when the selection leaves. The main agent previews its ring faintly on hover.
- When a node is selected near the right edge, the canvas pans so the node clears the side panel instead of hiding under it.
- A state change rolls the old label up and out of its row and the new one up into place, so the two never overlap. The latest reply fades in rising a few pixels, and its top fade only shows when the reply is long enough to scroll.
- The stop button pops in with a spring when an agent starts working while the pointer is over it. The model picker opens from the corner of its button and the model name crossfades when it changes.

## Sound

Agents make small sounds as they work, so you can follow them without looking. Each sound is a short, natural noise whose meaning matches its action, quiet and never alarming.

- Sounds are real recordings, not synthesis: short CC0 interface Foley from Kenney's Interface Sounds pack (packages/ui/src/audio/samples, with its license), trimmed, softened and encoded small. Each cue has several takes, picked at random without repeating the last one, and every play varies slightly in pitch, level, brightness and stereo position, over a touch of room, so nothing sounds identical twice. Every cue sits far below normal system volume.
- A message you send leaves with a soft paper scratch. An agent starting to think flicks a switch, and each tool call is a tiny click. Delegating drops something into another hand. A request for your approval asks with a short questioning tone, the only cue meant to catch your attention. Finishing winds down, done confirms warmly, an error is a soft low bump and a drained budget deflates.
- Each sound matches the motion of its status line and lands on it. Every line animation has an accent moment (the first crest of the thinking wave, the drop when delegating, the bend when done, the kink of an error, the slack of a drained budget), and the sound's own hit is scheduled to fall exactly on that frame. The thinking wave breathes in, finishing winds down, a drained budget deflates. With reduced motion there is no line animation, so sounds play right away.
- Sounds are short, from about 20 to 350 ms. They never pile up. Repeats of the same cue are merged, the thinking cue plays only when an agent starts work from rest (not between tool calls), tool ticks play at most once every few seconds per agent, and only a few sounds play per second however many agents are working. While the window is in the background, only approvals, finishes and errors play.
- Sounds are on by default and can be turned off next to theme and motion. The choice is saved with your other preferences.

## Accessibility

- A reduced motion mode, which also follows the system setting and replaces motion with simple fades.
- Nothing flashes more than three times per second.
- Action types and states are told apart by shape and icon as well as color.
- Contrast meets WCAG AA, focus is always visible, and the canvas, nodes, panel and inbox work with the keyboard and screen readers. This is one reason the canvas is drawn with DOM and SVG (React Flow) and not a bitmap canvas.

## Themes

- Light and dark, following the system setting by default.
- A theme is a file of design tokens (colors, fonts, spacing, radii, motion durations and easings) that turns into CSS variables.
- Spacing on a 4 px grid.
- Archivo (open source, OFL) bundled with the app, expanded width for names and titles, normal width for text, tabular figures for numbers.

## Icons

- Providers and external services (Claude, OpenAI, Google, OpenRouter, MCP servers and others) use their official icons, taken from their brand kits and used as their guidelines allow, never imitations drawn by us.
- Interface icons come from a single consistent icon set.

## Localization

- The interface is localized from the start. Every piece of text goes through translation keys, never hardcoded.
- The first languages are English, Spanish, Russian and Brazilian Portuguese. The app follows the system language by default, and you can change it in settings.
- Dates, numbers, percentages, money and durations are formatted for the chosen locale.
- Messages the backend shows to people (errors, warnings, approval requests) are sent as keys with parameters and translated by the interface.
- Plugins can ship their own translations.

## Writing

- Short, functional, active voice, named from the user's side.
- No en dash or em dash anywhere in the interface. Avoid colons.
- No eyebrow text, the small uppercase label above a title. A section that needs a name gets a real title, or none.
- Data is always humanized. No raw identifiers or event names on screen.
- Agents follow the same voice. Every agent gets one shared style instruction (packages/backend/src/providers/style.ts) through the right channel for its provider (developer instructions for Codex, a system message elsewhere): reply in the user's language, plain and direct, no emoji, no en or em dashes, Markdown only where it helps.

## Model picker

- One bordered unit: a search row on top, the list of models grouped by provider below, and a narrow rail of official provider icons along the side so you can see every provider without scrolling. Clicking an icon jumps to its group, and the icon of the group in view is marked.
- Favorites. Each model can be starred. A favorites entry at the top of the rail shows only the starred models, and the picker opens there when you have favorites. Favorites are stored in the backend preferences.
