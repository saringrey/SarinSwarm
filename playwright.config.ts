import { defineConfig } from '@playwright/test'

/**
 * The cockpit is exercised through a real window, a real PTY and a real
 * compositor, so mounting a panel or finishing a provider scan is not
 * instantaneous. The per-test budget is generous on purpose: it is what a loaded
 * machine needs, not a licence to assert less. Individual expectations carry
 * their own timeouts where a real process is starting or stopping.
 */
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.electron.spec.ts',
  workers: 1,
  timeout: 120000,
  use: { trace: 'retain-on-failure' },
  reporter: 'list'
})
