// Checks that a packaged SarinSwarm.app is completely signed, and installs it into /Applications.
//
//   node scripts/mac-app.mjs verify [path/to/SarinSwarm.app]
//   node scripts/mac-app.mjs install [path/to/SarinSwarm.app]
//
// macOS ties Screen Recording and Accessibility permission to the app's signature. A copy taken
// while signing is still running looks fine and opens, but macOS treats it as a different,
// unsigned app: every permission the user granted stops applying, and mirrored apps fail.
// Installing only through this script makes that impossible.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const config = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).build
const name = `${config.productName}.app`
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const quiet = (command, args) => { try { return run(command, args) } catch (error) { return `${error.stdout ?? ''}${error.stderr ?? ''}` } }

function built() {
  const found = ['mac-arm64', 'mac', 'mac-universal'].map(folder => resolve(config.directories.output, folder, name)).find(existsSync)
  if (!found) throw new Error(`No packaged app found under ${config.directories.output}/. Run "npm run package" first.`)
  return found
}

/** Throws unless the bundle is sealed, signed by a real identity, and carries this app's identifier. */
export function verify(app) {
  if (!existsSync(app)) throw new Error(`${app} does not exist.`)
  try { run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]) }
  catch (error) { throw new Error(`${app} is not completely signed (${String(error.stderr ?? error).trim().split('\n').pop()}). Wait for "npm run package" to finish, then try again.`) }
  // codesign prints the details on stderr.
  const details = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=2', app], { encoding: 'utf8' }).stderr ?? ''
  const field = key => details.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1] ?? ''
  if (field('Identifier') !== config.appId) throw new Error(`${app} is signed as "${field('Identifier') || 'nothing'}", not ${config.appId}.`)
  if (!field('TeamIdentifier') || field('TeamIdentifier') === 'not set') throw new Error(`${app} has only an ad-hoc signature. macOS would forget its privacy permissions.`)
  return { identifier: field('Identifier'), team: field('TeamIdentifier') }
}

function install(app) {
  const signature = verify(app)
  const target = join('/Applications', name)
  if (quiet('/usr/bin/pgrep', ['-f', `${target}/Contents/MacOS/`]).trim()) throw new Error(`${config.productName} is running. Quit it, then run this again.`)
  if (existsSync(target)) {
    const backups = resolve(config.directories.output, 'backups')
    mkdirSync(backups, { recursive: true })
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
    run('/usr/bin/ditto', ['-c', '-k', '--keepParent', target, join(backups, `${config.productName}-before-${stamp}.zip`)])
    const trash = join(homedir(), '.Trash', `${config.productName}-${stamp}.app`)
    try { renameSync(target, trash) } catch { rmSync(target, { recursive: true, force: true }) }
  }
  run('/usr/bin/ditto', [app, target])
  verify(target)
  console.log(`Installed ${target} (signed by team ${signature.team}).`)
}

const [command, path] = process.argv.slice(2)
try {
  // Packaging on another system has no macOS signature to check.
  if (process.platform !== 'darwin' && command === 'verify') { console.log('Signature check skipped: not macOS.'); process.exit(0) }
  if (process.platform !== 'darwin') throw new Error('This script is for macOS.')
  const app = path ? resolve(path) : built()
  if (command === 'verify') { const signature = verify(app); console.log(`${app} is signed by team ${signature.team}.`) }
  else if (command === 'install') install(app)
  else throw new Error('Usage: node scripts/mac-app.mjs verify|install [path/to/SarinSwarm.app]')
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
