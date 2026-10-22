import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
if (process.platform === 'darwin') {
  const require = createRequire(import.meta.url)
  const modulePath = require.resolve('node-pty/lib/utils')
  chmodSync(resolve(dirname(modulePath), require(modulePath).loadNativeModule('pty').dir, 'spawn-helper'), 0o755)
  mkdirSync('build/native', { recursive: true })
  execFileSync('swiftc', ['-O', 'native/SwarmControl.swift', '-o', 'build/native/swarm-control'], { stdio: 'inherit' })
}
