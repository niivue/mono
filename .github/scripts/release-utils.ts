// Shared helpers for the npm publish scripts.

export const run = (command: string[]) => {
  const result = Bun.spawnSync(command, {
    stdout: 'inherit',
    stderr: 'inherit',
  })
  if (result.exitCode !== 0) {
    throw new Error(`Command failed: ${command.join(' ')}`)
  }
}

export const output = (command: string[]): string => {
  const result = Bun.spawnSync(command, { stdout: 'pipe', stderr: 'inherit' })
  if (result.exitCode !== 0) {
    throw new Error(`Command failed: ${command.join(' ')}`)
  }
  return result.stdout.toString().trim()
}

export const parseReleaseTag = (
  tag: string,
): { project: string; version: string } | null => {
  const atIndex = tag.lastIndexOf('@')
  if (atIndex < 1) return null
  return { project: tag.slice(0, atIndex), version: tag.slice(atIndex + 1) }
}

// Build, verify and publish one project; `label` names it in the log.
// Returns the npm dist-tag used.
export const publishProject = (
  project: string,
  label: string,
  version: string,
): string => {
  const npmTag = version.includes('-') ? 'next' : 'latest'

  // `nx release publish --projects ...` intentionally excludes task
  // dependencies for filtered publishes, so targetDefaults on
  // nx-release-publish will not run `build` here. Run the project's Nx build
  // target explicitly so cached outputs are restored (or the package is built)
  // before npm packs the `files` allowlist.
  console.log(`Building ${project} before npm publish`)
  run(['bunx', 'nx', 'run', `${project}:build`])

  console.log(`Verifying built package files for ${project}`)
  run(['bun', '.github/scripts/verify-built-package.ts', project])

  console.log(`Publishing ${label} to npm with dist-tag '${npmTag}'`)
  run([
    'bunx',
    'nx',
    'release',
    'publish',
    '--projects',
    project,
    '--tag',
    npmTag,
    '--verbose',
  ])
  return npmTag
}
