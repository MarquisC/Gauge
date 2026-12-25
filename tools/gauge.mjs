import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [command, ...args] = process.argv.slice(2)
const scripts = {
  build: ['build.ps1'],
  test: ['build.ps1', '-Test'],
  install: ['install.ps1'],
  uninstall: ['uninstall.ps1'],
}

if (!(command in scripts)) {
  console.error('Usage: node tools/gauge.mjs build|test|install|uninstall')
  process.exit(1)
}

if (process.platform !== 'win32') {
  console.error('Gauge currently supports Windows 11. A native macOS backend is needed before it can be installed on macOS.')
  process.exit(1)
}

const [script, ...defaults] = scripts[command]
const powershell = join(process.env.SystemRoot || process.env.WINDIR, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const result = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, script), ...defaults, ...args], {
  cwd: root,
  stdio: 'inherit',
})
if (result.error) {
  console.error(result.error.message)
  process.exit(1)
}
process.exit(result.status ?? 1)
