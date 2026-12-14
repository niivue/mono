#!/usr/bin/env bun
// Build, verify, and publish npm packages for all TypeScript release tags at HEAD.
//
// Usage: bun .github/scripts/publish-npm-packages.ts

import { resolveNpmReleaseProjects } from './npm-release-projects'
import { output, parseReleaseTag, publishProject } from './release-utils'

// Only projects in the npm release group (nx.json) are published. Resolving
// this up front also fails the run if a public package is not in the group.
const npmReleaseProjects = resolveNpmReleaseProjects()

const tags = output(['git', 'tag', '--points-at', 'HEAD'])
  .split('\n')
  .filter(Boolean)

for (const tag of tags) {
  const parsed = parseReleaseTag(tag)
  if (!parsed || !npmReleaseProjects.has(parsed.project)) {
    continue
  }
  publishProject(parsed.project, tag, parsed.version)
}
