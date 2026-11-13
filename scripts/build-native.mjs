import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
if (process.platform === 'darwin') {
  const require = createRequire(import.meta.url)
  const modulePath = require.resolve('node-pty/lib/utils')
  chmodSync(resolve(dirname(modulePath), require(modulePath).loadNativeModule('pty').dir, 'spawn-helper'), 0o755)
  mkdirSync('build/native', { recursive: true })
  // One universal helper, so the same build works in the Apple Silicon and the Intel app.
  for (const arch of ['arm64', 'x86_64']) execFileSync('swiftc', ['-O', '-target', `${arch}-apple-macos12`, 'native/SwarmControl.swift', '-o', `build/native/swarm-control-${arch}`], { stdio: 'inherit' })
  execFileSync('lipo', ['-create', 'build/native/swarm-control-arm64', 'build/native/swarm-control-x86_64', '-output', 'build/native/swarm-control'], { stdio: 'inherit' })
  for (const arch of ['arm64', 'x86_64']) rmSync(`build/native/swarm-control-${arch}`)
  // Loaded by the main process so captured windows carry no pointer (native/capture-pointer.m).
  execFileSync('clang', ['-shared', '-undefined', 'dynamic_lookup', '-fobjc-arc', '-O2', '-framework', 'Foundation', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=12.0', 'native/capture-pointer.m', '-o', 'build/native/capture-pointer.node'], { stdio: 'inherit' })
}
