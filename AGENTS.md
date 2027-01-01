# AGENTS.md — AI Agent Instructions for NiiVue Monorepo

## Project overview

NiiVue is a browser-based medical image visualization ecosystem. This monorepo contains the core WebGPU/WebGL2 viewer, React bindings, extension libraries, demo applications, and a Python Jupyter widget (`ipyniivue`). The stack is TypeScript, Vite, Bun (package manager + runtime), Biome (lint/format), Nx (task orchestration + caching), and Pixi/hatchling (Python environments + wheels).

See `README.md` for a package overview and `CONTRIBUTING.md` for detailed development docs.

## Workspace layout

```
packages/       # Libraries (publishable). See each package's README for details.
apps/           # Demo applications (private, not published). See each app's README.
nx-tools/       # Custom Nx plugins and scripts (boundary checks, release, repo graph)
```

- Each `packages/*` and `apps/*` directory has its own `README.md`, `package.json`, `project.json`, and `tsconfig.json`.
- When working on a specific package or app, read its README first.

### Tags

Every project has two tags in its `project.json`:

- **`type:app`** or **`type:lib`** — apps live in `apps/`, libs live in `packages/`.
- **`lang:typescript`** or **`lang:python`** — `ipyniivue` is the one `lang:python` project.

### Workspace links

Dependencies between packages use `"workspace:*"` in `package.json`. Bun resolves these from the workspace root. The root `package.json` declares workspaces:

```json
"workspaces": ["apps/*", "packages/*"]
```

## Commands

**Package manager: Bun.** Always use `bun` and `bunx`, not `npm`/`npx`/`pnpm`/`yarn`.

```bash
bun install                          # Install all dependencies

bunx nx build <project>              # Single project (builds deps first)
bunx nx run-many -t build            # All projects
bunx nx affected -t build            # Only projects affected by current changes

bunx nx test <project>               # Single project
bunx nx affected -t test             # Only affected

bunx nx lint <project>               # Single project (Biome)
bunx nx affected -t lint             # Only affected

bunx nx typecheck <project>          # Single project (tsc --noEmit)
bunx nx affected -t typecheck        # Only affected

bunx nx run <project>:format         # Auto-fix formatting (Biome; `nx format` is Nx's Prettier, repo-wide)

bunx nx dev <project>                # Start dev server

bun run check-boundaries             # Enforce module boundary rules
bunx nx reset                        # Clear Nx cache
```

Prefer `nx affected` over `nx run-many` when working on a branch.

## Repository knowledge graph

Before broad source searches, use the local knowledge graph to identify the
smallest relevant project, files, symbols, tests, and documentation:

```bash
bun run graph:build
bun run graph:query <project-file-or-symbol> --depth=1 --max-nodes=30
```

The generated `.repo-graph/graph.json` is ignored and disposable. Rebuild it
when project configuration, imports, exported symbols, tests, or documentation
change. Use its output for routing, then inspect the selected source files; do
not treat the graph as a substitute for current code. See `KNOWLEDGE_GRAPH.md`.

## Creating new code

### When to create a new lib vs. app

- **Library** (`packages/`): reusable code published or consumed by other workspace projects. Tag `type:lib`.
- **Application** (`apps/`): runnable demo or standalone app, not imported by others. Tag `type:app`.

### Steps to add a new TypeScript project

1. Create directory under `apps/` or `packages/`.
2. Add `package.json` with `"type": "module"`. Use `workspace:*` for internal deps.
3. Add `tsconfig.json` — copy from an existing project; it extends the root `tsconfig.base.json`.
4. Add `project.json` following the pattern of an existing project. Required fields:
   - `name`, `projectType` (`"library"` or `"application"`),
   - `tags` (e.g. `["type:lib", "lang:typescript"]`),
   - `targets` — at minimum `build`, `lint`, `format`, `typecheck` (`lint`, `format` and `typecheck` take their command from `nx.json` `targetDefaults`; declare them as `{ "executor": "nx:run-commands" }`)
5. Run `bun install` from the repo root.

This repo does **not** use Nx generators. Projects are created manually, and Nx runs through `bunx`, whatever the generated Nx section at the end of this file suggests.

## Module boundaries

Enforced by `nx-tools/check-boundaries.js`. Run with `bun run check-boundaries`.

1. **No project may depend on an app.** Only libs (`type:lib`) are allowed as dependencies.
2. **Libs cannot depend on apps.**
3. **No cross-language dependencies.** TypeScript ↔ Python imports are forbidden.

## Code style

### Biome (sole linter/formatter)

Configured in root `biome.json`. Applies to all projects.

| Rule | Setting |
|------|---------|
| Indent | 2 spaces |
| Quotes | Single quotes |
| Semicolons | As needed (no mandatory semicolons) |
| `noExplicitAny` | **Error** — do not use `any` |
| `noNonNullAssertion` | **Error** — do not use `!` postfix |
| `noBarrelFile` | **Error** — do not create barrel/index re-export files |
| `noDoubleEquals` | **Error** — use `===` not `==` |
| `noUnusedVariables` | **Error** — prefix intentionally unused vars with `_` |
| `noUnusedImports` | **Error** — remove unused imports |
| `useImportType` | **Error** — use `import type` for type-only imports |
| Import sorting | Enabled via `organizeImports` assist |

**No emoji in source, scripts, or generated reports.** This includes status icons (traffic lights, check marks) in CI output, markdown summaries, and log messages. Use plain text.

### TypeScript

- **Target:** ESNext, **strict mode** enabled everywhere.
- **Path alias:** `@/*` → `./src/*` (used in some packages — check the project's `tsconfig.json`).
- TypeScript is only used for type checking (`tsc --noEmit`), not compilation.

### Commit messages

Conventional commits format. Used by Nx Release for automatic versioning.

```
feat: add new colormap support
fix: handle null volume in loader
chore: update dev dependencies
feat!: redesign public API   (breaking change)
```

## Testing

- Tests are co-located with source files as `*.test.ts` / `*.test.tsx`.
- Test runners vary by project — check the project's `project.json` `test` target.
- **`packages/niivue`** uses the **Bun test runner** (`bun test`). Coverage is enabled by default via `bunfig.toml` and outputs both a console summary (`text`) and `lcov` report to `coverage/`. The PR gate runs `coverage:check`, which fails when aggregate line or function coverage drops below the floors in `packages/niivue/package.json`.
- Other packages may use different test runners — always check `project.json`.

```bash
bunx nx test <project>               # Run a project's tests via Nx
cd packages/niivue && bun test       # Run niivue tests directly with coverage
```

## GitHub issues

Agents do not create GitHub issues in this repo unless the user asks for one
in the current conversation. Something found along the way is either fixed in
the PR or reported, as "Branch scope" describes.

## Branch scope

A branch does one job: the change it was opened for. Work on a branch
regularly turns up something else: a pre-existing bug on a neighbouring code
path, stale generated output, an API sharp edge, a test gap.

- **Found in a review pass on a PR** (including an AI-assisted one): fix it in
  that PR, even when it is a pre-existing bug in a caller of the changed code.
  Say in the PR description what each such fix is.
- **Found anywhere else:** if the fix is trivial, or the branch's change
  cannot be made without it, make it here and call it out in the PR.
  Otherwise do not fix it on the branch: tell the user what you found, with a
  repro and what the fix involves, and list it under an "Out of scope"
  heading in the PR description so the context is not lost when the branch
  merges. It is fixed later on its own branch, as its own PR.
- If it affects how the current PR should be reviewed or merged, say so in
  the PR description, whichever way it is handled.
- Before committing, revert incidental changes that a build or codegen step
  made to files the branch's change does not touch (for example regenerated
  bindings). If the regenerated output is stale on `main`, tell the user and
  list it under "Out of scope".

## PR size

Keep a PR small enough to review well. This is guidance, not a gate:

- Aim for at most about 250 changed lines (additions plus deletions) in
  existing TypeScript/JavaScript files.
- New files, test files (`*.test.*`, `*.spec.*`, `e2e/`) and generated files
  do not count, so a fix is not penalised for its tests.
- When a change will run larger, split it into PRs that each make one
  meaningful change (stacked if they depend on each other), or say in the PR
  description why it cannot be split.

## Before finishing a task

Run this sequence from the repo root. All commands must exit 0.

```bash
bunx nx affected -t format
bunx nx affected -t lint
bunx nx affected -t typecheck
bunx nx affected -t test
bunx nx affected -t build
bun run check-boundaries
```

**Always run codespell before pushing** — a separate CI job (`codespell.yml`)
spell-checks `packages/niivue` and a failure blocks the PR. Run it locally with
the same options CI uses (skip generated dirs that aren't in CI's checkout):

```bash
codespell --skip './.git,*/dist,*/dist-examples,*/node_modules,*/coverage,bun.lock' \
  --ignore-words-list aNormal,inout,aLo,hAx,LOD,mater,lod,nd,doubleClick \
  packages/niivue/src packages/niivue/examples packages/niivue/*.md \
  packages/niivue/notes
```

Fix real typos in place; for legitimate domain terms or short identifiers
(e.g. an FFT temp variable), rename to a non-flagged form rather than weakening
the dictionary, or—only if truly unavoidable—add the word to `ignore_words_list`
in `.github/workflows/codespell.yml`.

**On a Mac, after opening a PR or pushing to one** that touches `packages/niivue`,
`packages/uikit`, `packages/dev-images` or `packages/nv-mcp/src` (or another path
in `niivue-e2e.yml`'s filter), run the Metal e2e suite locally so CI
can skip its queued macOS job (needs write access to `niivue/mono`):

```bash
bun .github/scripts/local-metal.ts <pr-number>
```

The suite runs in about 2 minutes against roughly 12 on the CI runner, plus
install and build time. Stop any dev server on port 5273 first. Run it again
after every push: a new head commit has no local result, so CI runs Metal for it
until you do. See "CI workflows" under Gotchas.

If `nx affected` doesn't detect changes (e.g., on the default branch), target specific projects:

```bash
bunx nx run <project>:lint
bunx nx run <project>:typecheck
bunx nx run <project>:test
bunx nx run <project>:build
```

## NiiVue feature parity

The `@niivue/niivue` package in this repo is a complete rewrite of the old niivue package (`~/github/niivue/niivue/packages/niivue`). The new package does **not** aim for API compatibility — the public API is different and that is expected. However, most features from the old package should eventually be available in the new one. See `packages/niivue/FEATURE_PARITY.md` for a detailed tracking table of which features are present, missing, or deferred. Consult it before implementing features.

## MCP API parity

A new or changed public NiiVue API that accepts or returns serializable scene or viewer state should be accessible through `@niivue/nv-mcp`. When practical, add or update the MCP server tool schema, browser-side handler, documentation, and coverage in the same change, and verify that the tool drives the real NiiVue API rather than a demo-only substitute. Otherwise, list the missing MCP surface under "Out of scope" in the PR description. A missing MCP surface does not block merging a core NiiVue change.

Browser-integration APIs are exempt when they require DOM nodes, canvas attachment, event or callback registration, functions, browser-only objects such as `File`, or other non-serializable values. Document the exemption in the API change when it is not self-evident. Do not use an exemption for serializable scene operations, viewer state, or data-loading operations merely because their implementation runs in the browser.

## Releases

Managed via Nx Release with conventional commits (config in root `nx.json`):

- **TypeScript packages:** Independent versioning, tags as `{projectName}@{version}`
- **Python packages:** Independent versioning with Pixi version actions; `ipyniivue` goes to PyPI through the manual `publish-ipyniivue.yml`
- Project-level changelogs are auto-generated
- Merges landing close together can fail a Release run at the push with `atomic push failed ... (fetch first)`: `main` moved under it, and it published nothing. An automatic RC needs no rerun, since a subsequent successful Release run releases every merged change: check that it pushed a `chore(release): publish` commit with the tags (the run this commit triggers is always skipped). Rerun a failed manual stable release. To avoid the red run, wait for each Release run to finish before the next merge.

## Do not touch

- **`bun.lock`** — managed by Bun. Never edit manually.
- **`node_modules/`**, **`.nx/`**, **`dist/`**, **`.pixi/`** — generated/cached. Gitignored.
- **`packages/niivue/src/assets/matcaps/index.ts`** — auto-generated by `scripts/generate-assets.js`.
- **`CHANGELOG.md` files** — auto-generated by Nx Release.
- **`packages/dev-images/images/**`** — Git LFS–tracked binary files. Do not add/modify without Git LFS.
- **`nx-tools/`** — infrastructure scripts. Modify only if asked

## Gotchas

- **No barrel files.** Biome enforces `noBarrelFile: "error"`. Auto-generated asset index files in `packages/niivue/src/assets/` are the sole exception.
- **ipyniivue bindings are checked in.** A change to a public NiiVue property (a new enum value, a removed setter) must also update `packages/ipyniivue/api.generated.json`, `src/ipyniivue/_generated.py` and `src/ipyniivue/static/_widget.template.js`. Run `bunx nx codegen ipyniivue` and commit the result; the PR gate fails if the regenerated bindings differ from the committed ones.
- **`niivue` build requires codegen first.** The Nx target and `bun run build` handle this (`bun run codegen:assets` first), but if you run Vite manually in `packages/niivue`, run `bun run codegen:assets` first.
- **`workspace:*` peer dependencies.** Extensions that use NiiVue and `nv-react` declare `@niivue/niivue` as a peer dep — the local copy is used in dev, but consumers must install it themselves.
- **GitHub Pages deployment.** Pushing to `main` builds all examples and demo apps and deploys to GitHub Pages via `.github/workflows/niivue-ghpages.yml`. The build script is `.github/build-pages.sh` — run it locally with `--serve` to preview. Vite configs read the `VITE_BASE` env var to set the base path and rewrite absolute `/volumes/` and `/meshes/` URLs in bundled JS. The rewrite covers page script only: not HTML attributes (such as an `<option value>`) and not Worker bundles, so keep those URLs in page script (a worker should receive them in a message). Locally, the niivue dev server (`packages/niivue/vite.config.js`, port 8080) lays itself out like the Pages site: `/` serves `.github/pages/index.html` and `/<app>/...` serves the demo apps in `SITE_APPS` (read, like `APPS` in `build-pages.sh`, from `.github/pages/apps.txt`); `/docs/` explains how to run the docs site. `build-pages.sh --serve` serves the real build. Only the site root (niivue examples, built with `DEV_IMAGES_EMIT=1`) copies the `@niivue/dev-images` files into its output; the other apps load them from it via `VITE_IMAGES_BASE`, so a lone app build has no images (`vite preview` still serves them).
- **CI workflows.** `.github/workflows/pr_gate.yml` runs lint, typecheck, and test across all projects (`nx run-many`) on every push and PR to `main`, plus the niivue demo build (`build:examples`, to `packages/niivue/dist-examples`) and `check:demos`. `codespell.yml` spell-checks `packages/niivue` (ignore list lives in the workflow file). `niivue-e2e.yml` runs 3 browser-contract specs and the `render-*` reference specs (3 sharded jobs) on Ubuntu SwiftShader (pinned `ubuntu-26.04`: a new Ubuntu image needs a Playwright release that ships Chromium for it, so bump Playwright before moving the pin), and the full Playwright suite on macos-15 real Metal (`PLAYWRIGHT_CHROMIUM_CHANNEL=chromium`); Metal-only exclusions, when any are needed, go in the `test:e2e:metal` script in `packages/niivue/package.json` (none at present). `.github/scripts/local-metal.ts` (see "Before finishing a task") runs that suite on a local Mac at the PR head, posts a `local-metal` commit status, and removes then re-adds the `skip-metal` label (`--no-label` skips the label). The `metal-gate` job skips Metal only when the PR has the label and its head commit has a successful `local-metal` status, so a later push runs it again; pushes to `main` always run it. Adding or removing any label on a PR restarts its e2e run. The script runs the PR's code on your machine as you: it strips GitHub and npm tokens from the environment, but the code can still read your files and keychain, so read the diff. It refuses a fork PR unless `--reviewed=<sha>` names the head commit you read. Only the niivue package emits lcov coverage; `.github/scripts/lcov-to-summary.ts` (run with Bun, as `coverage:check`) parses it and appends a markdown table to `$GITHUB_STEP_SUMMARY`. The Metal job also merges unit and browser coverage (`coverage:merge`, `.github/scripts/coverage-merge.ts`). CI helper scripts live in `.github/scripts/` and are written in TypeScript, executed with `bun`.
- **Bun leaves orphaned nested installs behind.** `bun install` (even `--frozen-lockfile` or `--force`) does not remove a package's old nested `node_modules/<dep>` after a dependency bump moves it to the root, so a stale copy keeps winning resolution (a leftover `packages/niivue/node_modules/vite` 7.3.2 survived the Vite 8 move and broke builds and tests in odd ways). After a dependency bump, or when a tool reports an unexpected version, clear them and reinstall from the repo root (the `cd` keeps `find` from reaching other projects): `cd "$(git rev-parse --show-toplevel)" && find . -name node_modules -type d -prune -exec rm -rf {} + && bun install`.
- **Playwright reuses a server already on port 5273** (`reuseExistingServer` outside CI), even one started from another worktree. Tests then run against that worktree's code, and its Vite `fs.allow` refuses this checkout's files (uikit specs fail with "Failed to fetch dynamically imported module"). Check `lsof -nP -iTCP:5273` before an e2e run.
- **Playwright versions are pinned exactly, in every package that uses it** (`packages/niivue`, `packages/nv-ext-tile`, `packages/ipyniivue`, `apps/demo-ext-tile`, `apps/docs`, `apps/iiif-volumetric-demo`, `apps/medgfx/web`). Bump them together so `bun.lock` holds one copy.
- **`bundledDeps` named input** (`nx.json`): the output files of the build's dependency tasks, transitively. `^typescript` hashes only dependency sources, so a cached app build survives a dependency change that alters its built output (e.g. a dep's own dependency bump or build config). An app build that bundles a workspace package's `dist` (Vite resolving `@niivue/*` through package `exports`) must list `bundledDeps` in its `build.inputs`; one that reads only sources can skip it.
- **Shared `tsconfig.base.json`.** Most project `tsconfig.json` files extend the root `tsconfig.base.json` and add only their own options. Copy from an existing project when creating a new one.
- **Git LFS required for test images.** `packages/dev-images/images/` uses LFS. Run `git lfs pull` if files are pointers.
- **Feature parity tracking.** `packages/niivue/FEATURE_PARITY.md` tracks which features from the old NiiVue exist in the rewrite. Consult before implementing features.
- **"Your AI agent configuration is outdated."** Nx prints this after a task when an agent counts as configured (Copilot does on any machine with VS Code and Nx Console, given this `AGENTS.md`) and its generator would still write files. Those are the gitignored per-checkout `.github/{agents,prompts,skills}` (Codex: `.codex/`, `.agents/`), so every fresh clone or worktree warns; `AGENTS.md` itself is current. Run `NX_AI_FILES_USE_LOCAL=true bunx nx configure-ai-agents --agents copilot --no-interactive` once per checkout: it writes only ignored files. If it fails with `generateFiles: No files found`, macOS has purged its `$TMPDIR` cache: `rm -rf "$TMPDIR/nx-ai-agents-config"` and rerun. If the warning stays, `bunx nx daemon --stop`: the daemon caches the status. Without the variable the command downloads `nx@latest`; the daemon always judges against `nx@latest`, so a later Nx release can make a checkout outdated again. Do not commit those files or edit this file to silence it. Agents: if Nx prints this warning, tell the user and point to this note; do not run the generator yourself.


<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

## General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax


<!-- nx configuration end-->
