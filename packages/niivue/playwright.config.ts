import { defineConfig, devices } from '@playwright/test'
import { coverageEnabled } from './e2e/coverage'
import { channel, defaultLaunchOptions } from './e2e/launchOptions'

// End-to-end tests that need a real browser: rendering, a GPU context, DOM
// image decoding, real Workers and canvas input. State and logic tests drive a
// headless controller under bun test instead (src/testing/headless.ts). These
// run against the Vite dev server (source is served directly, same as the
// demos). Kept OUT of the hermetic unit `test` target — run with
// `bun run test:e2e` (or `nx e2e niivue`).
//
// Demo pages are checked statically (typecheck, check:demos, build:examples),
// not loaded here (#586).

const PORT = 5273
// An IP, not `localhost`: on a CI runner that name can resolve to ::1 for the
// server and 127.0.0.1 for the readiness poll (or the reverse), so a server
// that is up is never seen and webServer times out.
const BASE_URL = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: './e2e',
  // Reference images (e2e/render-reference.spec.ts) are shared by every
  // platform and GPU (Metal, SwiftShader): no {platform} in the path.
  snapshotPathTemplate: '{testDir}/__snapshots__/{testFilePath}/{arg}{ext}',
  expect: {
    // The one tolerance for every reference image, Metal and SwiftShader.
    // Each renderer is bit-stable run to run. Metal against SwiftShader, at
    // this threshold (about 4 grey levels), differs in at most 21 pixels
    // (colorbar text), 2 elsewhere (silhouette and crosshair edges); the
    // ratio allows 64 of 25600. A looser threshold hides real regressions: at
    // 0.1, a 10% dimmer mesh diffuse term still passed.
    toMatchSnapshot: { threshold: 0.02, maxDiffPixelRatio: 0.0025 },
  },
  // E2E_COVERAGE=1 (`bun run test:e2e:coverage`): browser JS coverage to
  // coverage-e2e/lcov.info, see e2e/coverage.ts.
  globalSetup: coverageEnabled ? './e2e/coverageGlobalSetup.ts' : undefined,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Chromium 156+ on real GPUs (the `chromium` channel) can deadlock a
  // renderer in its WebGPU reply path under parallel load (~1 in 5 full runs;
  // 149 did not). The page never recovers, so retry once in a fresh worker
  // rather than going serial (3x slower).
  retries: process.env.CI || channel ? 1 : 0,
  // The JSON report feeds .github/scripts/check-no-skipped-tests.ts.
  reporter: process.env.CI
    ? [
        ['list'],
        ['html', { open: 'never' }],
        ['json', { outputFile: 'test-results/results.json' }],
      ]
    : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    launchOptions: defaultLaunchOptions,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // E2E_BUNDLE=1 tests a build; much faster per test, see vite.config.e2e.ts.
    command: process.env.E2E_BUNDLE
      ? 'bun run e2e:serve:bundle'
      : 'bun run e2e:serve',
    // On CI, wait for Vite's own Local: line instead of polling the URL: a
    // request that lands while Vite is still starting under Bun can hang it
    // for good (about 1 cold start in 5 on the Ubuntu runners). Locally the
    // URL also finds a server to reuse.
    ...(process.env.CI
      ? { wait: { stdout: /Local:\s+http/ } }
      : { url: `${BASE_URL}/examples/index.html` }),
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // Piped so a startup hang shows the server's own output in the CI log.
    stdout: 'pipe',
    stderr: 'pipe',
  },
})
