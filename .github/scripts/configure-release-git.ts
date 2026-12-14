#!/usr/bin/env bun
// Configure git identity for release commits.
//
// Usage: bun .github/scripts/configure-release-git.ts

import { run } from './release-utils'

run(['git', 'config', 'user.name', 'github-actions[bot]'])
run([
  'git',
  'config',
  'user.email',
  '41898282+github-actions[bot]@users.noreply.github.com',
])
