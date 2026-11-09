// node-pty starts a worker thread from its own folder on Windows. In a packaged
// app that folder is inside app.asar, and worker threads cannot load scripts
// from an asar archive. node-pty only rewrites the VS Code layout
// (node_modules.asar), so this also points the worker at app.asar.unpacked,
// where package.json's asarUnpack already puts node-pty. Safe to run twice.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'

const require = createRequire(import.meta.url)
const file = join(dirname(require.resolve('node-pty/package.json')), 'lib', 'windowsConoutConnection.js')
const before = "__dirname.replace('node_modules.asar', 'node_modules.asar.unpacked')"
const after = "__dirname.replace(/app\\.asar(?=[\\\\/])/, 'app.asar.unpacked').replace('node_modules.asar', 'node_modules.asar.unpacked')"
const source = readFileSync(file, 'utf8')
if (source.includes(after)) console.log('node-pty worker path already patched')
else if (source.includes(before)) { writeFileSync(file, source.replace(before, after)); console.log('patched node-pty worker path for app.asar') }
else throw new Error(`node-pty changed: ${file} no longer has the expected worker path line. Re-check the asar workaround.`)
