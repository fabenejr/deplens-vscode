# deplens for VS Code

[deplens](https://github.com/fabenejr/deplens) inside the editor: see, explain and manage your project's dependencies.

> Early development.

- The **deplens** icon in the Activity Bar opens every direct dependency by workspace, with where each is imported, and the problems: version drift, peer dependency issues, deprecated packages, undeclared imports and packages installed at several versions.
- In `package.json`, each dependency line ends with the installed version and its problems, with a summary above each section.
- On an import line, the editor says which version it resolves to.
- The same problems show as diagnostics in `package.json` and in the files with undeclared imports.
- Hovering a dependency, in `package.json` or on an import, shows why it is installed and offers to change it.
- **Show Graph** draws the dependency graph in a tab of VS Code's integrated browser, for the whole project or one package.
- A dependency change can be planned, read as a diff and committed on a new branch.
- An upgrade can be explained from its changelogs and type declarations, with an AI summary if you ask for one.
- `deplens mcp` is offered to the editor's AI assistant.

Diagnostics in manifests and the hover cover Node projects. Python and Rust projects get the view and the undeclared imports.

## Changing a dependency

**deplens: Plan a Change…**, or the compare button on a problem, asks what to change and simulates it in a temporary copy. The manifests open in the diff editor, and the **Planned change** view lists the files, the versions that move, the problems introduced and fixed, and the code that imports what changes. The lockfile is generated, so it has no diff.

Nothing is written until you choose **Apply** and confirm. deplens then creates a branch, switches to it and commits there. It needs a clean working tree, and does not install packages: run the command it gives you.

**Explain Upgrade…** gathers changelog entries and declaration changes from the registry and GitHub, and shows exactly what an AI provider would receive. It is sent only if you choose **Send**. The provider and its key are set up in deplens (dashboard or `deplens auth`), not in the extension.

## AI assistant

The extension registers `deplens mcp` as an MCP server for each folder with a lockfile; start it from **MCP: List Servers**. Its tools only read, and what they return (package names, versions, paths of files that import them, changelogs) goes to the assistant's provider.

## Requirements

VS Code 1.101 or newer, and a `deplens` executable, version 0.2.0 or newer: set `deplens.path` to its absolute path, or put it on `PATH`. The platform packages ship one inside.

## Commands

| Command | What it does |
|---|---|
| deplens: Show Graph | Starts the server if needed and shows the graph |
| deplens: Start Server / Stop Server / Restart Server | Controls the server |
| deplens: Refresh Problems | Reads the problems again |
| deplens: Plan a Change… | Simulates a dependency change and shows the diff |
| deplens: Show Planned Diff / Discard Plan | Opens the diff again, or forgets the plan |
| deplens: Explain Upgrade… | Shows what changes between the two versions |
| deplens: Apply Planned Change… | Commits the plan on a new branch, after you confirm |
| deplens: Show Output | Shows what deplens printed |

deplens starts when you open a trusted workspace with a lockfile; turn that off with `deplens.autoStart`. `deplens.inlineAnnotations`, `deplens.codeLens` and `deplens.currentLine` turn the annotations off, and `deplens.openIn` set to `browser` opens the graph outside the editor. A changed lockfile is read again by itself, but source files are scanned at startup: restart the server after changing imports.

The status bar item shows whether the server is running; click it to show the graph.

## Security

- The extension is disabled in untrusted workspaces, because deplens can run the project's package manager.
- `deplens.path` is a user setting; a workspace cannot change which executable runs.
- deplens listens on loopback only and requires a per-session token, which the extension never writes to its output.
- No telemetry. AI keys stay in deplens.

## Development

```sh
npm install
npm test
npm run build
```

Press F5 in VS Code to try the extension in a new window.

To also test against a real deplens, set `DEPLENS_BIN` to the executable and `DEPLENS_FIXTURE` to a folder with a lockfile before `npm test`.

To build a package for one platform, which downloads the deplens release named in `package.json` and verifies it with the GitHub CLI:

```sh
npm run fetch-binary -- win32-x64
npm run package -- --target win32-x64
```

## License

[MIT](LICENSE)
