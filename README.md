# deplens for VS Code

[deplens](https://github.com/fabenejr/deplens) inside the editor: see, explain and manage your project's dependencies.

> Early development. The extension starts and stops deplens for your workspace and opens its dashboard in the browser. Problem trees, diagnostics and hovers are not built yet.

## Requirements

A `deplens` executable: set `deplens.path` to its absolute path, or put it on `PATH`. The platform packages ship one inside.

## Commands

| Command | What it does |
|---|---|
| deplens: Open Dashboard | Starts the server if needed and opens the web UI |
| deplens: Start Server / Stop Server / Restart Server | Controls the server |
| deplens: Show Output | Shows what deplens printed |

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
