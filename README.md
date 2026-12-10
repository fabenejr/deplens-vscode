# deplens for VS Code

See, explain and change your project's dependencies without leaving the editor, powered by [deplens](https://github.com/fabenejr/deplens).

> Early development. Not on the Marketplace or Open VSX yet: see [Install](#install).

![The deplens view next to a package.json annotated with installed versions and problems](media/screenshots/overview.png)

## What you get

**Where the code is**

- Each dependency line in `package.json` ends with the installed version and its problems, with a summary above each section.
- Hovering a dependency, in `package.json` or on an import, shows why it is installed and offers to change it.
- An import line says which version it resolves to.

![Hover on a dependency, with its problems, why it is installed and the actions](media/screenshots/hover.png)

**In the Activity Bar**

- **Dependencies:** every direct dependency by workspace, with the files that import it.
- **Problems:** version drift, peer dependency issues, deprecated packages, undeclared imports and packages installed at several versions. They also show as diagnostics in `package.json` and on the import lines.

**Acting on it**

- Plan a change, read it as a diff, and commit it on a new branch.
- Explain an upgrade from its changelogs and type declarations, with an AI summary only if you ask for one.
- Open the dashboard in the browser, for the whole project or one package.
- Let the editor's AI assistant query your dependencies through `deplens mcp`.

## Supported projects

deplens reads the lockfile at the root of the folder.

| | pnpm, npm | uv, Cargo |
|---|---|---|
| Version drift and several versions | yes | yes |
| Peer issues, deprecated packages, undeclared imports | yes | no |
| Dependencies view | with the files that import each | versions only |
| Annotations, hovers and diagnostics in the editor | yes | no |
| Plan, apply and explain a change | yes | no |
| Dashboard and MCP server | yes | yes |

Moving a version to the catalog is offered for pnpm only.

## Install

You need VS Code 1.101 or newer.

Each platform package (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `win32-x64`) ships the `deplens` executable inside. Until the extension is published, run the [package workflow](https://github.com/fabenejr/deplens-vscode/actions/workflows/package.yml) in your fork, or [build one yourself](#packaging), and install it:

```sh
code --install-extension deplens-win32-x64.vsix
```

A package without the executable uses the one in `deplens.path`, or on `PATH`. It must be version 0.2.0 or newer.

## Getting started

1. Open a folder with `pnpm-lock.yaml`, `package-lock.json`, `uv.lock` or `Cargo.lock` and trust the workspace.
2. deplens starts by itself; the status bar item shows whether it is running, and opens the dashboard when clicked.
3. Open the **deplens** icon in the Activity Bar, or any `package.json`.

A changed lockfile is read again by itself. Source files are scanned at startup, so run **deplens: Restart Server** after changing imports.

## Changing a dependency

**deplens: Plan a Change…**, also on each problem and dependency, asks what to do (update, align, replace, remove or move to the catalog) and simulates it in a temporary copy. The manifests open in the diff editor, and the **Planned change** view lists the files, the versions that move, the problems introduced and fixed, and the code that imports what changes. The lockfile is generated, so it has no diff.

Planning runs your package manager, which needs to be installed and to reach the registry.

Nothing is written until you choose **Apply** and confirm. deplens then creates a branch, switches to it and commits there, running your Git hooks. It needs a Git repository with no uncommitted changes to tracked files. It does not install packages: run the command it gives you.

**Explain Upgrade…** gathers changelog entries and declaration changes from the registry and GitHub, and shows exactly what an AI provider would receive. It is sent only if you choose **Send**. The provider and its key are set up in deplens (dashboard or `deplens auth`), not in the extension.

## AI assistant

The extension registers `deplens mcp` as an MCP server for each folder with a lockfile; start it from **MCP: List Servers**. Its tools only read, and what they return (package names, versions, paths of files that import them, changelogs) goes to the assistant's provider.

## Commands

| Command | What it does |
|---|---|
| deplens: Open Dashboard | Starts the server if needed and opens the web UI |
| deplens: Start Server / Stop Server / Restart Server | Controls the server |
| deplens: Refresh Problems | Reads the lockfile findings again |
| deplens: Plan a Change… | Simulates a dependency change and shows the diff |
| deplens: Show Planned Diff / Discard Plan | Opens the diff again, or forgets the plan |
| deplens: Explain Upgrade… | Shows what changes between the two versions |
| deplens: Apply Planned Change… | Commits the plan on a new branch, after you confirm |
| deplens: Show Output | Shows what deplens printed |

## Settings

| Setting | Default | What it does |
|---|---|---|
| `deplens.path` | empty | Absolute path to a `deplens` executable |
| `deplens.autoStart` | `true` | Start when a trusted workspace with a lockfile is opened |
| `deplens.inlineAnnotations` | `true` | Version and problems at the end of dependency lines |
| `deplens.codeLens` | `true` | Summary and actions above the dependencies |
| `deplens.currentLine` | `true` | Version of the import on the current line |

A window with several folders does not start by itself: run a command and choose the folder.

## Troubleshooting

Run **deplens: Show Output** first.

- **"deplens was not found"**: set `deplens.path`, or put `deplens` on `PATH`.
- **"This deplens is too old"**: the one on `PATH` is older than 0.2.0.
- **Nothing starts**: check that the workspace is trusted and the lockfile is at the root of the folder.

## Security

- The extension is disabled in untrusted workspaces, because deplens can run the project's package manager.
- `deplens.path` is a user setting; a workspace cannot change which executable runs.
- deplens listens on loopback only and requires a per-session token, which the extension never writes to its output.
- No telemetry. AI keys stay in deplens.

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
```

Press F5 in VS Code to try the extension in a new window. It needs a `deplens` 0.2.0 or newer, as above.

To also test against a real deplens, set `DEPLENS_BIN` to the executable and `DEPLENS_FIXTURE` to `internal/lockfile/pnpm/testdata/workspace` of a deplens checkout, then run `npm test`. Those tests need npm, Git and network access.

### Packaging

This downloads the deplens release named in `package.json` and verifies it with the GitHub CLI:

```sh
npm run fetch-binary -- win32-x64
npm run package -- --target win32-x64
```

## License

[MIT](LICENSE)
