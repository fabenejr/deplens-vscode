# Security policy

## Supported versions

deplens for VS Code is in preview. Only the latest release receives security fixes.

| Version | Supported |
|---|---|
| 0.1.x (latest) | Yes |
| Older | No |

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through [GitHub Security Advisories](https://github.com/fabenejr/deplens-vscode/security/advisories/new). Include the extension version, your VS Code version and OS, the steps to reproduce, and the impact you expect. You will get an acknowledgement as soon as possible, and we will keep you informed while a fix is prepared and coordinate disclosure with you.

## Scope

In scope:

- The extension code in this repository: how it starts the `deplens` executable, talks to it, renders its data in the editor and opens the dashboard.
- The handling of the per-session token, Workspace Trust, the machine-scoped `deplens.path` setting, and the consent step before anything is sent to an AI provider.
- The packaging scripts and workflows that bundle and verify the `deplens` binary.

Out of scope, please report these upstream:

- The `deplens` CLI, its server, dashboard and MCP server: [fabenejr/deplens](https://github.com/fabenejr/deplens/security/advisories/new).
- VS Code itself, package managers (pnpm, npm, uv, Cargo) and AI providers.
- Vulnerabilities in the dependencies of the project you open with deplens; deplens helps you find and change them, but does not own them.

## Security design

The [README](README.md#enterprise-and-security) describes the protections in place: Workspace Trust, a machine-scoped executable path, loopback-only communication with a per-session token, no telemetry, opt-in AI with a preview of the payload, and a binary verified with `gh attestation verify` at packaging time.
