// Builds build/native/swarm-control.exe, the Windows window-control helper,
// with mingw-w64 (cross-compiles from macOS or Linux; on Windows use MSYS2).
// The built .exe is kept in build/native so packaging works without a compiler.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
const compiler = process.env.MINGW_CC || 'x86_64-w64-mingw32-gcc'
mkdirSync('build/native', { recursive: true })
execFileSync(compiler, ['-O2', '-s', '-Wall', '-Wextra', '-Wno-unused-parameter', '-static', 'native/swarm-control-win.c', '-o', 'build/native/swarm-control.exe', '-ldwmapi', '-luser32'], { stdio: 'inherit' })
console.log('built build/native/swarm-control.exe')
