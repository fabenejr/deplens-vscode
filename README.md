# deplens for VS Code

[deplens](https://github.com/fabenejr/deplens) inside the editor: see, explain and manage your project's dependencies.

> Early development.

- A **deplens** view in the Explorer lists version drift, peer dependency issues, deprecated packages, undeclared imports and packages installed at several versions.
- The same problems show as diagnostics in `package.json` and in the files with undeclared imports.
- Hovering a dependency in `package.json` shows why it is installed.
- The dashboard opens in the browser, for the whole project or one package.

Diagnostics in manifests and the hover cover Node projects. Python and Rust projects get the view and the undeclared imports.

## Requirements

A `deplens` executable, version 0.2.0 or newer: set `deplens.path` to its absolute path, or put it on `PATH`. The platform packages ship one inside.

## Commands

| Command | What it does |
|---|---|
| deplens: Open Dashboard | Starts the server if needed and opens the web UI |
| deplens: Start Server / Stop Server / Restart Server | Controls the server |
| deplens: Refresh Problems | Reads the problems again |
| deplens: Show Output | Shows what deplens printed |

deplens starts when you open a trusted workspace with a lockfile; turn that off with `deplens.autoStart`. A changed lockfile is read again by itself, but source files are scanned at startup: restart the server after changing imports.

The status bar item shows whether the server is running; click it to open the dashboard.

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
