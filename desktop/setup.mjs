import { spawnSync } from 'node:child_process'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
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
if (process.platform !== 'win32') throw new Error('Gauge requires Windows.')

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

const bundle = command === 'install' ? options.package ?? await (await import('./package.mjs')).packageDesktop() : null
windowsSetup(bundle)
