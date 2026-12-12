/**
 * Run a demo's processes together (e.g. its server and the Vite dev server).
 *
 * If any child exits, take the others down with it before exiting
 * ourselves; otherwise an early crash (for example EADDRINUSE) leaves an
 * orphaned vite/bun bound to a port and the next run will fail mysteriously.
 */
import { type ChildProcess, spawn } from 'node:child_process'

/** Each entry: [name, command, args]. */
export function runDevProcesses(
  processes: ReadonlyArray<readonly [string, string, string[]]>,
): void {
  const children = new Map<string, ChildProcess>()
  let shuttingDown = false

  function shutdown(code = 0): void {
    if (shuttingDown) return
    shuttingDown = true
    // The timer below is unref'd: if every child is already gone the loop
    // empties first, so carry the code on exitCode too.
    process.exitCode = code
    for (const [name, c] of children) {
      if (!c.killed) {
        try {
          c.kill('SIGTERM')
        } catch (err) {
          console.error(`[${name}] kill failed:`, err)
        }
      }
    }
    // Give children a beat to flush, then exit. If they refuse to die in
    // 2s, force-kill them and leave. Every child still here is alive (exit
    // removes it); c.killed only says SIGTERM was sent, not that it worked.
    setTimeout(() => {
      for (const c of children.values()) c.kill('SIGKILL')
      process.exit(code)
    }, 2000).unref()
  }

  for (const [name, cmd, args] of processes) {
    const child = spawn(cmd, args, {
      stdio: 'inherit',
      env: { ...process.env, FORCE_COLOR: '1' },
    })
    children.set(name, child)
    child.on('exit', (code, signal) => {
      children.delete(name)
      console.log(
        `[${name}] exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`,
      )
      if (!shuttingDown) shutdown(code ?? 0)
    })
  }

  process.on('SIGINT', () => shutdown(0))
  process.on('SIGTERM', () => shutdown(0))
}
