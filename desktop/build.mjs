import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
if (process.platform === 'win32') {
  const powershell = join(process.env.SystemRoot || process.env.WINDIR, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const result = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'adapters', 'windows', 'build.ps1')], { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
} else if (process.platform === 'darwin') {
  console.log('Using the native macOS Bluetooth System Information adapter.')
} else {
  console.error('Gauge currently has Windows and macOS adapters.')
  process.exit(1)
}
