# Connect your AI assistant

deplens registers an MCP server for every folder with a lockfile, so agent mode in the chat can ask it about your dependencies: why a package is installed, what an upgrade would change, which versions drift.

1. Open the chat and switch to **Agent** mode.
2. Open the tools picker and enable **deplens**.
3. Ask, for example: *"Why is lodash installed, and can I remove it?"*

Other MCP clients can run `deplens mcp -dir <folder>` themselves.
