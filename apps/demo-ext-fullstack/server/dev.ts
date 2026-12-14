// Run the niimath server and the Vite dev server together.
import { runDevProcesses } from '@niivue/dev-tooling/run-dev-processes'

runDevProcesses([
  ['server', 'bun', ['server/server.ts']],
  ['vite', 'bunx', ['--bun', 'vite', '--open', '/index.html']],
])
