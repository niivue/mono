// Run the MCP server and the Vite dev server together.
import { runDevProcesses } from '@niivue/dev-tooling/run-dev-processes'

runDevProcesses([
  ['server', 'bun', ['server/server.ts']],
  // Vite runs under Node here, not `--bun`: the page's `/agent` WebSocket
  // proxy goes through http-proxy's upgrade path, which hangs under Bun's
  // node:http (the upgrade never reaches the MCP server).
  ['vite', 'bunx', ['vite', '--open', '/index.html']],
])
