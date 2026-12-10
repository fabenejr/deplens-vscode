# Changelog

All notable changes to this extension are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-10 (preview)

First public preview, published as `fabenejr.deplens` with the display name "deplens — Dependency Insights".

### Added

- Start, stop and restart deplens for a workspace folder, and open its dashboard in an editor tab, or in the browser with **Open Dashboard in Browser** or `deplens.dashboard.openIn`. The editor tab needs deplens 0.3.0 or newer and the desktop app; with an older one, or in VS Code in a browser, the dashboard opens in the browser.
- One package per platform (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `win32-x64`), with the deplens binary inside, verified against its release checksums and build attestation when packaged.
- Problem view, diagnostics in `package.json` and source files, and a hover that says why a dependency is installed.
- A deplens icon in the Activity Bar, with the dependencies of each workspace.
- Installed versions and problems inline in `package.json`, CodeLens above its sections, and the version of the import on the current line.
- Plan a dependency change, read it in the diff editor and commit it on a new branch.
- Explain an upgrade, showing what would be sent to the AI provider before anything is.
- `deplens mcp` registered as an MCP server in the editor. VS Code 1.101 or newer is needed.
- A status bar item with the state of deplens and the number of warnings.
- **deplens: Show Actions…**, a quick pick with every action, opened from the status bar or with `Ctrl+Alt+Shift+D` (`Cmd+Alt+Shift+D` on macOS).
- **deplens: Open Settings** and **deplens: Get Started**, which opens the "Get started with deplens" walkthrough.
- View title buttons to open the dashboard or start deplens, with Restart, Stop, Output and Settings in the overflow menu.

[Unreleased]: https://github.com/fabenejr/deplens-vscode/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/fabenejr/deplens-vscode/releases/tag/v0.1.0
