# Changelog

## Unreleased

### Added

- Start, stop and restart deplens for a workspace folder, and open its dashboard.
- One package per platform, with the deplens binary inside.
- Problem view, diagnostics in `package.json` and source files, and a hover that says why a dependency is installed.
- A deplens icon in the Activity Bar, with the dependencies of each workspace.
- Installed versions and problems inline in `package.json`, CodeLens above its sections, and the version of the import on the current line.
- The dependency graph inside the editor.
- Plan a dependency change, read it in the diff editor and commit it on a new branch.
- Explain an upgrade, showing what would be sent to the AI provider before anything is.
- `deplens mcp` registered as an MCP server in the editor. VS Code 1.101 or newer is needed.
