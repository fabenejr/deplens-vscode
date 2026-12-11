# Contributing to deplens for VS Code

Thanks for helping. Bug reports, ideas and pull requests are all welcome. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

The extension is a client of the [deplens](https://github.com/fabenejr/deplens) CLI. Problems with how dependencies are analyzed, planned or explained usually belong there; problems with how they show in VS Code belong here.

## Development setup

You need Node.js 24 (as in CI), Git, and VS Code 1.101 or newer.

```sh
npm ci
npm run typecheck
npm test
npm run build
```

Open the folder in VS Code and press F5 to start an Extension Development Host with the extension loaded. `npm run watch` rebuilds on every change.

The extension needs a `deplens` executable, version 0.2.0 or newer. Set `deplens.path` in your user settings, put it on `PATH`, or download the bundled one for your platform:

```sh
npm run fetch-binary -- win32-x64   # or linux-x64, linux-arm64, darwin-x64, darwin-arm64
```

`fetch-binary` uses the GitHub CLI (`gh`) to download the release and verify its attestation.

### Tests against a real deplens

Set `DEPLENS_BIN` to the executable and `DEPLENS_FIXTURE` to `internal/lockfile/pnpm/testdata/workspace` of a deplens checkout, then run `npm test`. Those tests need npm, Git and network access.

### Packaging

```sh
npm run fetch-binary -- win32-x64
npm run package -- --target win32-x64
npm run check-bundle
```

## Commit style

Commits follow [Conventional Commits](https://www.conventionalcommits.org/), as in the existing history:

- `feat: show dependencies in the Activity Bar and inline in the editor`
- `fix: no import hover outside Node projects`
- `docs: rewrite the README with screenshots`
- `chore: keep @types/node on its current major`

Use the imperative or a short statement of the result, in lower case, without a trailing period. Keep one logical change per commit.

## Pull requests

1. Branch from `main` (for example `fix/hover-outside-node`).
2. Keep the change focused, and open an issue first for anything large.
3. Fill in the pull request template.

Checklist:

- [ ] `npm run typecheck` and `npm test` pass.
- [ ] `npm run build` succeeds.
- [ ] Tests cover the change where practical.
- [ ] User-facing changes are described in `CHANGELOG.md` under "Unreleased", and in `README.md` when needed.
- [ ] Nothing new is sent off the machine without the user's consent, and no telemetry is added.
- [ ] The session token is never logged or shown.

`main` is protected: every change goes through a pull request, and it merges only when the `test` (Linux, macOS and Windows), `audit`, `contract` and CodeQL checks pass.

## Releases

Maintainers only. Bump `version` in `package.json`, add its section to `CHANGELOG.md`, merge, then tag `main` with `v<version>` and push the tag. The `package` workflow builds one VSIX per platform, creates the GitHub Release and publishes to the Marketplace with trusted publishing. Release tags cannot be moved or deleted.

## Reporting security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).
