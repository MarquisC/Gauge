import { execFile, spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, parse, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'

const here = dirname(fileURLToPath(import.meta.url))
const product = 'com.transductive.gauge.desktop'
const execute = promisify(execFile)
const [command, ...args] = process.argv.slice(2)
const options = { noLaunch: false, noRegistration: false }
for (let index = 0; index < args.length; index++) {
  const argument = args[index]
  if (argument === '--install-dir' || argument === '--package') {
    const value = args[++index]
    if (!value || value.startsWith('--')) throw new Error(`${argument} requires a path.`)
    options[argument === '--install-dir' ? 'directory' : 'package'] = resolve(value)
  } else if (argument === '--no-launch') options.noLaunch = true
  else if (argument === '--no-registration') options.noRegistration = true
  else throw new Error(`Unknown installer option: ${argument}`)
}
if (!['install', 'uninstall'].includes(command)) throw new Error('Usage: node desktop/setup.mjs install|uninstall')
if (!['win32', 'darwin'].includes(process.platform)) throw new Error('Gauge supports Windows and macOS.')

function run(file, arguments_) {
  const result = spawnSync(file, arguments_, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${basename(file)} failed.`)
}

function windowsSetup(bundle) {
  const powershell = join(process.env.SystemRoot || process.env.WINDIR, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const script = join(here, command === 'install' ? 'install-windows.ps1' : 'uninstall-windows.ps1')
  const flags = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script]
  if (bundle) flags.push('-PackagePath', bundle)
  if (options.directory) flags.push('-InstallRoot', options.directory)
  if (options.noRegistration) flags.push('-NoRegistration')
  if (command === 'install' && options.noLaunch) flags.push('-NoLaunch')
  run(powershell, flags)
}

function macRecord(bundle) {
  try {
    const record = JSON.parse(readFileSync(join(bundle, 'Contents', 'Resources', 'app', 'gauge-install.json'), 'utf8'))
    return record.product === product ? record : null
  } catch { return null }
}

function removeMacBundle(bundle) {
  if (!existsSync(bundle)) return
  const absolute = resolve(bundle)
  if (absolute === parse(absolute).root || lstatSync(absolute).isSymbolicLink() || !macRecord(absolute)) {
    throw new Error(`Refusing to remove an unrecognized application: ${absolute}`)
  }
  rmSync(absolute, { recursive: true, force: true })
}

async function stopMac(bundle) {
  const executables = ['Gauge', 'Gauge Desktop'].map(name => join(bundle, 'Contents', 'MacOS', name))
  const { stdout } = await execute('/bin/ps', ['-axo', 'pid=,command='])
  const matching = stdout.split('\n').map(line => line.trim().match(/^(\d+)\s+(.+)$/)).filter(Boolean)
    .filter(([, , commandLine]) => executables.some(executable => commandLine === executable || commandLine.startsWith(`${executable} `)))
    .map(([, pid]) => Number(pid))
  for (const pid of matching) { try { process.kill(pid, 'SIGTERM') } catch (error) { if (error.code !== 'ESRCH') throw error } }
  for (let attempt = 0; matching.length && attempt < 100; attempt++) {
    for (let index = matching.length - 1; index >= 0; index--) {
      try { process.kill(matching[index], 0) } catch (error) { if (error.code === 'ESRCH') matching.splice(index, 1); else throw error }
    }
    if (matching.length) await new Promise(resolve => setTimeout(resolve, 100))
  }
  if (matching.length) throw new Error('Close Gauge before continuing.')
}

async function macSetup(bundle) {
  const legacy = join(homedir(), 'Applications', 'Gauge Desktop.app')
  // Older in-app updaters explicitly pass the previous default bundle path.
  const useDefault = !options.directory || options.directory === legacy
  const target = useDefault ? join(homedir(), 'Applications', 'Gauge.app') : options.directory
  const migrateLegacy = useDefault && Boolean(macRecord(legacy))
  if (!target.endsWith('.app')) throw new Error('Choose an application bundle path ending in .app.')
  if (command === 'uninstall') {
    const targets = [...new Set([target, ...(migrateLegacy ? [legacy] : [])])].filter(existsSync)
    if (!targets.length) { console.log('Gauge is already uninstalled.'); return }
    for (const path of targets) {
      if (!macRecord(path) || lstatSync(path).isSymbolicLink()) throw new Error(`No recognized Gauge installation at ${path}`)
    }
    for (const path of targets) { await stopMac(path); removeMacBundle(path) }
    console.log('Gauge uninstalled. Your desktop preferences are retained.')
    return
  }
  if (existsSync(target) && (lstatSync(target).isSymbolicLink() || !macRecord(target))) throw new Error(`The installation destination is already occupied: ${target}`)
  if (migrateLegacy && lstatSync(legacy).isSymbolicLink()) throw new Error(`Refusing to migrate a linked application: ${legacy}`)
  if (!macRecord(bundle) || resolve(bundle) === resolve(target)) throw new Error('The macOS package is incomplete or overlaps the installation path.')
  if (!existsSync(join(bundle, 'Contents', 'MacOS', 'Gauge'))) throw new Error('The macOS package is missing the Gauge executable.')
  mkdirSync(dirname(target), { recursive: true })
  const stage = `${target}.stage-${randomUUID()}`, backup = `${target}.previous-${randomUUID()}`
  try {
    run('/usr/bin/ditto', [bundle, stage])
    if (!macRecord(stage)) throw new Error('Could not stage the Gauge application.')
    await stopMac(target)
    if (migrateLegacy) await stopMac(legacy)
    if (existsSync(target)) renameSync(target, backup)
    try { renameSync(stage, target) }
    catch (error) { if (existsSync(backup) && !existsSync(target)) renameSync(backup, target); throw error }
    if (existsSync(backup)) removeMacBundle(backup)
    if (migrateLegacy) removeMacBundle(legacy)
    console.log(`Gauge installed to ${target}`)
    if (!options.noLaunch) run('/usr/bin/open', [target])
  } finally {
    if (existsSync(stage) && dirname(resolve(stage)) === dirname(resolve(target)) && basename(stage).startsWith(`${basename(target)}.stage-`) && !lstatSync(stage).isSymbolicLink()) {
      rmSync(stage, { recursive: true, force: true })
    }
  }
}

const bundle = command === 'install' ? options.package ?? await (await import('./package.mjs')).packageDesktop() : null
if (process.platform === 'win32') windowsSetup(bundle)
else await macSetup(bundle)
