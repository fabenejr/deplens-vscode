# deplens — Dependency Insights for VS Code

**Find version drift, duplicates and broken peers across your monorepo, then fix them on a branch you can review, without leaving the editor.**

[![Visual Studio Marketplace version](https://img.shields.io/visual-studio-marketplace/v/fabenejr.deplens-insights?label=Marketplace)](https://marketplace.visualstudio.com/items?itemName=fabenejr.deplens-insights)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/fabenejr.deplens-insights)](https://marketplace.visualstudio.com/items?itemName=fabenejr.deplens-insights)
[![Rating](https://img.shields.io/visual-studio-marketplace/r/fabenejr.deplens-insights)](https://marketplace.visualstudio.com/items?itemName=fabenejr.deplens-insights&ssr=false#review-details)
[![Open VSX](https://img.shields.io/open-vsx/v/fabenejr/deplens?label=Open%20VSX)](https://open-vsx.org/extension/fabenejr/deplens-insights)
[![CI](https://github.com/fabenejr/deplens-vscode/actions/workflows/ci.yml/badge.svg)](https://github.com/fabenejr/deplens-vscode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/fabenejr/deplens-vscode/blob/main/LICENSE)

deplens for VS Code brings the [deplens](https://github.com/fabenejr/deplens) engine into your editor: every dependency in `package.json` shows its installed version and problems, every import tells you what it resolves to, and every fix is planned in a sandbox and committed on its own Git branch. Version 0.1.0 is a preview.

![The deplens view next to a package.json annotated with installed versions and problems](https://raw.githubusercontent.com/fabenejr/deplens-vscode/main/media/screenshots/overview.png)

## Why deplens

- **Catch drift before it breaks a build.** See when workspaces of the same monorepo pin different versions of a package, when a package is installed at several versions, when a peer dependency is not satisfied, when a package is deprecated, and when code imports something it never declared.
- **Know which installed versions are vulnerable.** Known security advisories from [OSV.dev](https://osv.dev) (free, no account), or from your own signed-in Snyk CLI, show on the dependency that is affected or that brings it in, with the version that fixes them and a plan to get there.
- **Answers where the code is.** Installed versions and problems sit at the end of each dependency line, and a hover explains why a package is installed, in `package.json` and on the import itself.
- **Safe changes, reviewed as a diff.** Updates, alignments, replacements and removals are simulated in a temporary copy first. Nothing is written until you confirm, and then the change lands as a commit on a new branch, with your Git hooks.
- **Your code goes to AI only when you say so.** Explain Upgrade shows exactly what an AI provider would receive and sends nothing until you choose **Send**. The extension sends no telemetry.
- **Local by design.** deplens runs on your machine, listens on loopback only and requires a per-session token.

## Quick start

1. **Install** from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=fabenejr.deplens-insights), from [Open VSX](https://open-vsx.org/extension/fabenejr/deplens-insights), or from a terminal:

   ```sh
   code --install-extension fabenejr.deplens-insights
   ```

2. **Open a folder** with `pnpm-lock.yaml`, `package-lock.json`, `uv.lock` or `Cargo.lock` at its root, and trust the workspace.
3. **Look at the status bar.** deplens starts by itself and the status bar item shows its state and the number of warnings. Click it for every action, or run **deplens: Get Started** for a short walkthrough.

The platform packages ship the `deplens` executable, so there is nothing else to install. VS Code 1.101 or newer is required.

## Features

### In package.json and your source files

- Each dependency line ends with the installed version and its problems, with a CodeLens summary and actions above each section.
- Hovering a dependency, in `package.json` or on an import, shows its problems, why it is installed, and actions to change it.
- The import on the current line says which version it resolves to.
- Problems also appear as diagnostics in `package.json` and on the import lines, so they show in the Problems panel. Known vulnerabilities are warnings when high or critical, link to the advisory, and offer a quick fix that plans the update to the fixed version.

![Hover on a dependency, with its problems, why it is installed and the actions](https://raw.githubusercontent.com/fabenejr/deplens-vscode/main/media/screenshots/hover.png)

### In the Activity Bar

- **Dependencies:** every direct dependency by workspace, with the files that import it.
- **Problems:** vulnerable packages, version drift, peer dependency issues, deprecated packages, undeclared imports and packages installed at several versions.
- **Planned change:** the files, the versions that move, the problems introduced and fixed, and the code that imports what changes.

The view title has **Open Dashboard** or **Start** at hand, with **Restart**, **Stop**, **Output** and **Settings** in its overflow menu.

### Status bar and quick actions

The status bar item shows whether deplens is running and how many warnings it found. Clicking it, or pressing `Ctrl+Alt+Shift+D` (`Cmd+Alt+Shift+D` on macOS), opens **deplens: Show Actions…**: start, restart or stop, open the dashboard, refresh, plan a change and act on the current plan, explain an upgrade, show the output, open the settings, or get started.

### Known vulnerabilities

deplens looks up every installed version in [OSV.dev](https://osv.dev), which needs no account, and shows **Vulnerable packages** in the Problems view: the advisories (GHSA, CVE, PYSEC, RUSTSEC ids), their severity, the first version that fixes them and the workspaces that use the package. A direct dependency is marked on its line in `package.json`; a transitive one on the dependency that brings it in. The hover lists the advisories, and **Plan a Change** offers the update to the fixed version first, or the update of the package that brings it in. Explaining that upgrade says, for each advisory, whether the new version fixes it.

Only package names and versions are sent to OSV.dev, never your code. Answers are cached for 6 hours; offline, deplens uses the cache and the Problems view says what could not be checked. Set `deplens.vulnerabilities.source` to `snyk` to use your own Snyk CLI instead (installed and signed in with `snyk auth`), or to `off`. deplens does not scan your code: for that, use Snyk's own extension.

### Plan, review and apply a change

**deplens: Plan a Change…**, also offered on each problem and dependency, asks what to do (update, align, replace, remove, or move to the pnpm catalog) and simulates it in a temporary copy with your package manager. The manifests open in the diff editor. The lockfile is generated, so it has no diff.

When you choose **Apply** and confirm, deplens creates a branch, switches to it and commits there, running your Git hooks. It needs a Git repository with no uncommitted changes to tracked files, and it does not install packages: it gives you the command to run.

### Explain an upgrade

**deplens: Explain Upgrade…** gathers changelog entries and type declaration changes between two versions from the registry and GitHub. An AI summary is optional: you see the exact payload first, and it is sent only if you choose **Send**. Choose the AI provider with **deplens: Configure AI Provider…**: Anthropic Claude, OpenAI, Google Gemini, OpenRouter, Ollama, any OpenAI-compatible server, or your ChatGPT plan. Its API key is kept in VS Code's secret storage (your system keychain) and given only to the deplens process, never written to settings or logs. Leave `deplens.ai.provider` empty to use the provider set up in the deplens dashboard or with `deplens auth`.

### Dashboard

**deplens: Open Dashboard** opens the deplens web UI in an editor tab next to your code, for the whole project or for one package. **deplens: Open Dashboard in Browser**, also a button on that tab, opens the same dashboard in your web browser. Set `deplens.dashboard.openIn` to `browser` to always use the browser. The editor tab needs deplens 0.3.0 or newer and the desktop app; with an older one, or in VS Code in a browser (such as Codespaces on the web), the dashboard opens in the browser.

### For AI assistants (MCP)

The extension registers `deplens mcp` as an MCP server for each folder with a lockfile; start it from **MCP: List Servers**. Its tools only read. What they return (package names, versions, paths of the files that import them, changelogs) goes to your assistant's provider.

## Supported projects

deplens reads the lockfile at the root of the folder.

| | pnpm, npm | uv, Cargo |
|---|---|---|
| Version drift and packages at several versions | Yes | Yes |
| Peer issues, deprecated packages, undeclared imports | Yes | No |
| Dependencies view | With the files that import each | Versions only |
| Annotations, hovers and diagnostics in the editor | Yes | No |
| Plan, apply and explain a change | Yes | No |
| Dashboard and MCP server | Yes | Yes |

Moving a version to the catalog is offered for pnpm only.

## Commands

| Command | What it does |
|---|---|
| deplens: Show Actions… (`Ctrl+Alt+Shift+D` / `Cmd+Alt+Shift+D`) | Opens a menu with every action, also from the status bar |
| deplens: Get Started | Opens the "Get started with deplens" walkthrough |
| deplens: Open Dashboard | Starts the server if needed and opens the web UI in an editor tab |
| deplens: Open Dashboard in Browser | Opens the same web UI in your browser |
| deplens: Start Server / Stop Server / Restart Server | Controls the server |
| deplens: Refresh Problems | Reads the lockfile findings again |
| deplens: Plan a Change… | Simulates a dependency change and shows the diff |
| deplens: Show Planned Diff / Discard Plan | Opens the diff again, or forgets the plan |
| deplens: Apply Planned Change… | Commits the plan on a new branch, after you confirm |
| deplens: Explain Upgrade… | Shows what changes between the two versions |
| deplens: Configure AI Provider… | Chooses the provider, model, server and API key for Explain Upgrade |
| deplens: Set AI API Key… / Remove AI API Key… | Saves or forgets a provider's key in the editor's secret storage |
| deplens: Show Output | Shows what deplens printed |
| deplens: Open Settings | Opens the deplens settings |

## Settings

| Setting | Default | What it does |
|---|---|---|
| `deplens.path` | empty | Absolute path to a `deplens` executable. Machine scope: a workspace cannot set it |
| `deplens.autoStart` | `true` | Start when a trusted workspace with a lockfile is opened |
| `deplens.inlineAnnotations` | `true` | Version and problems at the end of dependency lines |
| `deplens.codeLens` | `true` | Summary and actions above the dependencies |
| `deplens.currentLine` | `true` | Version of the import on the current line |
| `deplens.dashboard.openIn` | `editor` | Where Open Dashboard shows the dashboard: `editor` or `browser` |
| `deplens.ai.provider` | empty | AI provider for Explain Upgrade; empty uses what deplens saved |
| `deplens.ai.model` | empty | Model of that provider; empty uses its default |
| `deplens.ai.baseUrl` | empty | Server of the `ollama` or `compatible` provider |
| `deplens.vulnerabilities.source` | `osv` | Where known vulnerabilities come from: `osv` (OSV.dev, no account), `snyk` (your signed-in Snyk CLI) or `off`. Machine scope: a workspace cannot set it |

When `deplens.path` is empty, the executable shipped with the extension is used, then the one on `PATH`. It must be deplens 0.2.0 or newer.

## Enterprise and security

- **Workspace Trust required.** The extension is disabled in untrusted workspaces, because deplens can run the project's package manager.
- **Pinned executable.** `deplens.path` is machine-scoped, so a repository cannot change which binary runs.
- **Vulnerability lookups you control.** `deplens.vulnerabilities.source` is machine-scoped too, so a repository cannot send your dependency list elsewhere. OSV.dev receives package names and versions only; with `snyk`, your Snyk CLI sends Snyk the dependency tree it resolves. `off` stops both in the editor. The MCP server gets the same setting when your deplens takes it there; a version that does not honour `off` for MCP still asks OSV.dev when your assistant asks for vulnerabilities. The Snyk token is never read or logged by deplens.
- **Loopback only, per-session token.** The extension accepts only a `127.0.0.1` address from deplens and authenticates every request with a random per-session token, which it never writes to its output and never follows across redirects.
- **No telemetry.** The extension collects nothing.
- **AI is opt-in.** Explain Upgrade previews the exact payload; nothing goes to an AI provider until you choose **Send**.
- **AI keys in the keychain.** Keys set in the extension live in VS Code's secret storage and reach deplens only through its environment. `deplens.ai.provider`, `deplens.ai.model` and `deplens.ai.baseUrl` are machine-scoped, so a repository cannot choose where your evidence and key go. The key of an OpenAI-compatible server is saved for that server only: change `deplens.ai.baseUrl` and the extension asks for a new one. With a key, `http` addresses are accepted only for this machine.
- **Remote development.** deplens runs as a workspace extension, next to your code, in Remote - SSH, WSL, Dev Containers and Codespaces. The dashboard, in its editor tab (desktop app only) or in the browser, is reached through VS Code's port forwarding (`asExternalUri`).
- **Verified binary.** The bundled `deplens` executable is checked against the release checksums and its build provenance is verified with `gh attestation verify` when the extension is packaged.
- **Changes on a branch.** Applying a plan never touches your current branch: it commits on a new one, with your hooks, after you confirm.

See [SECURITY.md](https://github.com/fabenejr/deplens-vscode/blob/main/SECURITY.md) to report a vulnerability.

## FAQ and troubleshooting

Run **deplens: Show Output** first; it shows what deplens printed.

**"deplens was not found".** You are using a package without the executable. Set `deplens.path`, or put `deplens` on `PATH`.

**"This deplens is too old".** The executable found is older than 0.2.0. Update it, or clear `deplens.path` to use the bundled one.

**Nothing starts.** Check that the workspace is trusted and that the lockfile is at the root of the folder. A window with several folders does not start by itself: run a command and choose the folder.

**An import I just added is not recognized.** Source files are scanned at startup. A changed lockfile is read again by itself, but run **deplens: Restart Server** after changing imports.

**"Vulnerabilities not checked".** OSV.dev could not be reached and nothing was cached, the Snyk CLI failed (not installed, not signed in: run `snyk auth`), or deplens did not answer the request. The message in the Problems view says which. Other problems are still shown.

**Planning fails.** Planning runs your package manager, which must be installed and able to reach the registry.

**Does my code leave my machine?** Not unless you ask. The analysis runs locally. The installed package names and versions are sent to OSV.dev to look up known vulnerabilities, unless `deplens.vulnerabilities.source` is `off`. Explain Upgrade fetches public changelogs from the registry and GitHub, and sends a summary request to an AI provider only after you preview it and choose **Send**. The MCP server answers your own AI assistant, which runs only when you start it.

## Roadmap

deplens is in preview. Upcoming work focuses on deeper support for more ecosystems and smoother day-to-day upgrades. Ideas and requests are welcome in [the issue tracker](https://github.com/fabenejr/deplens-vscode/issues).

## Contributing

Bug reports, ideas and pull requests are welcome. Read [CONTRIBUTING.md](https://github.com/fabenejr/deplens-vscode/blob/main/CONTRIBUTING.md) to get started, and see [SUPPORT.md](https://github.com/fabenejr/deplens-vscode/blob/main/SUPPORT.md) for where to ask questions. This project follows a [Code of Conduct](https://github.com/fabenejr/deplens-vscode/blob/main/CODE_OF_CONDUCT.md).

## Building from source

```sh
npm ci
npm run typecheck
npm test
npm run build
```

Press F5 in VS Code to try the extension in a new window. Without a bundled binary it needs `deplens` 0.2.0 or newer in `deplens.path` or on `PATH`.

To also test against a real deplens, set `DEPLENS_BIN` to the executable and `DEPLENS_FIXTURE` to `internal/lockfile/pnpm/testdata/workspace` of a deplens checkout, then run `npm test`. Those tests need npm, Git and network access.

To build a platform package, download the deplens release named in `package.json` (verified with the GitHub CLI) and package it for one target (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64` or `win32-x64`):

```sh
npm run fetch-binary -- win32-x64
npm run package -- --target win32-x64
code --install-extension deplens-win32-x64-0.1.0.vsix
```

## License

[MIT](https://github.com/fabenejr/deplens-vscode/blob/main/LICENSE)
