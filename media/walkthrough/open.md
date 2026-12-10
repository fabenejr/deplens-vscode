# Open a project with a lockfile

deplens reads the lockfile of the folder you open:

| Ecosystem | Lockfile |
| --- | --- |
| pnpm | `pnpm-lock.yaml` |
| npm | `package-lock.json` |
| uv | `uv.lock` |
| Cargo | `Cargo.lock` |

It starts on its own in a trusted folder with one of these at its root. Turn that off with the `deplens.autoStart` setting and start it from the status bar instead.
