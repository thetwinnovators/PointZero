import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts', 'tests/**/*.test.ts'],

    // ── Why the default timeout was wrong for this suite ─────────────────────
    //
    // Vitest defaults to 5s, which is a sensible budget for a pure unit test.
    // Much of this suite is not one: tests here launch Chromium to render a
    // PDF, walk real directories, and write SQLite — on Windows, behind
    // on-access antivirus, with a hundred and seventy files running in
    // parallel.
    //
    // Measured by running the whole suite eight times back to back: five of
    // those runs failed, with three to six tests timing out each time, spread
    // across six unrelated files — the charts end-to-end render, the report
    // PDF, the document gate, auto-filing, a connection-status check and the
    // Flow Reports job manager. Every single failure was `Test timed out in
    // 5000ms`, and every one of them passed on a quieter run. Not one was a
    // wrong answer.
    //
    // A suite that fails three tests at random is a suite people stop reading,
    // and the first real regression it catches gets waved through as "just the
    // flake". Twenty seconds is enough to absorb the contention and still short
    // enough that a genuinely hung test fails while somebody is watching.
    //
    // This is not a licence for slow tests. If something here starts taking
    // fifteen seconds on an idle machine, that is a regression in the code, and
    // the fix is in the code rather than in this number.
    testTimeout: 20_000,
    // Hooks that build a fixture repository and open a database want the same
    // headroom. The ones that need much more already say so at the call site.
    hookTimeout: 30_000,
  },
})
