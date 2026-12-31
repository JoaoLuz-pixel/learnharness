<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/lh_banner_dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/lh_banner_light.png">
    <img src="docs/assets/lh_banner_light.png" alt="LearnHarness" width="640">
  </picture>
</p>

<p align="center"><strong>An agent harness for learning.</strong></p>

> **Unofficial fork.** This is a community fork of [LearnHarness](https://github.com/amosblomqvist/learnharness) by Amos Blomqvist, maintained by [JoaoLuz-pixel](https://github.com/JoaoLuz-pixel). It is not affiliated with or endorsed by the original project; all credit for LearnHarness belongs to its author and [contributors](https://github.com/amosblomqvist/learnharness/graphs/contributors). Licensed AGPL-3.0, like the original. See [NOTICE.md](NOTICE.md) for credits and the dated list of this fork's changes. The official app is at [learnharness.ai](https://learnharness.ai).

<p align="center">
  <a href="https://joaoluz-pixel.github.io/learnharness/download/">Download (fork)</a> ·
  <a href="https://github.com/amosblomqvist/learnharness">Original project</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/JoaoLuz-pixel/learnharness/issues">Issues (fork)</a> ·
  <a href="https://discord.gg/5tCHHQEB2e">Discord</a>
</p>

## What this fork adds

On top of LearnHarness 0.9.0, including its community plugin catalog, but without its Session Notes plugin, which was removed because this fork's cheat sheets already cover everything it adds ([details and dates in NOTICE.md](NOTICE.md)):

- **Images and documents in the chat:** paste or drop images, and attach documents by paste, drop or paperclip in both the main bar and the "Thinking while reading" box. The agent reads Word, PowerPoint, Excel, OpenDocument and `.zip` files.
- **"Thinking while reading" send:** post a remark or question at any time; the open question is paused and the teacher responds.
- **Device Sync:** shared learning progress across your devices, through your OneDrive, iCloud Drive, Dropbox or Google Drive folder, through one of your own computers ("Host sync on this device", reachable from any network with Tailscale), or through an SSH endpoint you control. One endpoint can hold several syncs: a device joins one or creates its own, and can change sync later. A sync can have a password that encrypts it, so only devices that know it can read or join it.
- **Cheat sheets:** add any teacher answer (or a selected part) to the session's cheat sheet with one click, edit it in markdown, and export it as PDF, Word, Markdown or plain text.
- **Community plugins from a file:** next to the catalog's Browse, install a plugin from its `.zip` (button or drag and drop); plugins installed this way or by hand update from their GitHub releases and can be uninstalled from their entry. Plugins can react to being uninstalled (`ctx.onUninstall`).
- **Detachable answer box (desktop):** move the answer box, with its plugin editors, into its own window so it never scrolls away ("Thinking while reading" and the dictation/model bar stay in the main window); close it or drag it back onto its spot to reattach.
- **Settings that survive restarts:** "Don't ask again", unsent drafts and keyboard shortcuts.
- **Native Windows ARM64 build** for Windows on ARM PCs.

LearnHarness uses AI agents to plan and teach lessons from your current understanding to your goal. It builds a detailed picture of what you understand and how you reason. That picture is updated as you learn.

Instead of just giving you an explanation, it uses your answers and thinking to decide what you need next. Teaching builds understanding one reasoning step at a time. Practice makes it usable. A persistent knowledge graph carries it across sessions.

![LearnHarness teaching session](docs/assets/teaching-session.png)

## How it works

1. **Measure.** Before teaching, the agent finds where your understanding ends on each part the lesson depends on. Your answers, confidence, and thinking show it where to start.
2. **Plan.** It works out a dependency map from that starting point to your goal. You can see the plan, and the lesson adapts when your understanding turns out different.
3. **Teach.** Each step builds on something you already understand. You predict, get an explanation, and check your understanding. Confusions are repaired before anything is built on them. The aim is for the goal to feel obviously true, not merely familiar.
4. **Practice.** Separate sessions pose varied problems that require the right knowledge to come to mind without being named first. Problems and hints adapt to your reasoning.

**Think out loud.** The thinking fields let you explain your reasoning, uncertainties, and reactions in your own words. This is how the agent gets a detailed picture rather than just a record of right and wrong answers. You can type or use dictation.

**Bring your files.** In the desktop app, attach PDFs, photos, or any other file with the paperclip, or drag them in. The file stays where it is: the message carries its path, and the agent reads it from there.

The agent can also research questions in the background, create visual explanations, show your own images in the lesson and mark them up with arrows and labels (including figures it crops straight out of your PDFs, such as lecture slides), and build interactive demonstrations.

## Knowledge that carries forward

What you are taught accumulates as propositions and reasoning chains: individual claims and the premises that lead to them. The graph shows this structure, with links back to the source sessions. You can also import notes.

Future teaching sessions can read the graph instead of starting from scratch. Practice sessions can draw their material from it. It stores the ideas and their connections, not ratings of your ability.

![LearnHarness knowledge graph](docs/assets/knowledge-graph.png)

## Download and get started

**[Download this fork's build](https://joaoluz-pixel.github.io/learnharness/download/)** · [Fork releases](https://github.com/JoaoLuz-pixel/learnharness/releases) · The original app: [learnharness.ai](https://learnharness.ai)

- **macOS (Apple Silicon):** DMG. Drag the app to Applications. This fork's macOS build is **unsigned and not notarized**: on first launch, right-click the app and choose **Open** (or System Settings → Privacy & Security → **Open Anyway**). In-app updates don't work for unsigned macOS apps, so download new versions from the page above.
- **Windows (x64 or ARM64):** run the installer for your PC's processor: `x64` for most PCs, `arm64` for Windows on ARM (for example Snapdragon laptops), where it runs natively instead of under emulation. It is currently unsigned; Windows may show an “unknown publisher” or SmartScreen warning.
- **Linux (x64):** make the AppImage executable and open it, or install the Debian/Ubuntu `.deb`.

Choose your models, then start a session with what you want to understand. You can use provider API keys, supported subscription connections in the desktop app, an installed [Claude Code CLI](docs/claude-code.md), or a [custom OpenAI-compatible endpoint](docs/custom-providers.md), including a local model server. Dictation supports cloud services, a custom transcription server, and on-device Parakeet with an explicitly downloaded speech model. Web search uses separate service keys. Web research can use a Tavily, Brave, Exa, Firecrawl, or Ollama key in Settings → Providers → Search. Ollama search uses its hosted service, not a local model server.

See [Getting started](docs/getting-started.md) for model setup, dictation, files, and notes imports, and [context, caching, and costs](docs/compaction-accounting.md) for advanced cache preferences.

In-app updates work on Windows and Linux; this fork's unsigned macOS build updates by downloading the new version.

## Your keys, your data

- **Your keys and models.** No LearnHarness subscription or markup. Billing depends on your provider, CLI configuration, subscription, or local setup. The live cost meter estimates known API costs, not subscription, CLI, or custom-endpoint charges.
- **Local storage.** Your chats, graph, settings, and API keys live on your machine. Learning records are plain files you can inspect.
- **External services.** Models run through your configured providers. Model requests send the context needed for the task; web research and dictation also contact external services. Local storage does not mean offline processing.
- **Inspectable behavior.** System prompts are visible and editable. The app is open source under the AGPL-3.0 license.

## Development and support

```bash
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
npm test           # fixtures and fake providers
```

See the [documentation index](docs/README.md) for all guides, [development](docs/development.md) for setup and checks, [architecture](docs/architecture.md) for the runtime, [keyboard shortcuts](docs/keyboard.md), [themes](docs/themes.md) for the theme file format, and [desktop builds and releases](docs/desktop-release.md).

For trusted local plugins, start with the [authoring guide and capability map](docs/plugin-authoring.md). It links the question, practice-problem, submission, view-context and UI contracts. Use [`examples/plugins/`](examples/plugins/) for small runnable templates, [`plugins/`](plugins/) for feature source projects, and the [host architecture](docs/plugin-architecture.md) for internals.

Questions, bug reports, and feature requests about this fork's builds: [this fork's Issues](https://github.com/JoaoLuz-pixel/learnharness/issues). For the official app from [learnharness.ai](https://learnharness.ai), use the [original project's Issues](https://github.com/amosblomqvist/learnharness/issues).

Security vulnerabilities: report privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## License

[AGPL-3.0](LICENSE), unchanged from the original. LearnHarness is by Amos Blomqvist and contributors; this fork's credits and changes are in [NOTICE.md](NOTICE.md).

The app is free and open forever. If we ever charge for anything, it will be for convenience — managed keys, hosting — never for features you can run locally.
