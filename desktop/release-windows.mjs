import { createHash } from 'node:crypto'
import { createReadStream, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { packageDesktop, version } from './package.mjs'

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Build the Windows release on x64 Windows.')
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..'), build = join(root, 'build')
const packagePath = await packageDesktop()
const output = join(build, 'releases')
mkdirSync(output, { recursive: true })
const stage = mkdtempSync(join(build, 'windows-release-'))
const archive = join(output, `Gauge-${version}-windows-x64.zip`)
try {
  cpSync(packagePath, join(stage, 'app'), { recursive: true })
  mkdirSync(join(stage, 'desktop')); mkdirSync(join(stage, 'tools'))
  for (const file of ['install-windows.ps1', 'uninstall-windows.ps1', 'windows-package-common.ps1']) cpSync(join(here, file), join(stage, 'desktop', file))
  cpSync(join(root, 'tools', 'setup-common.ps1'), join(stage, 'tools', 'setup-common.ps1'))
  cpSync(join(root, 'LICENSE'), join(stage, 'LICENSE.txt'))
  writeFileSync(join(stage, 'install.cmd'), '@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0desktop\\install-windows.ps1" -PackagePath "%~dp0app" %*\r\nset "GAUGE_EXIT=%ERRORLEVEL%"\r\nif not "%GAUGE_EXIT%"=="0" pause\r\nexit /b %GAUGE_EXIT%\r\n')
  writeFileSync(join(stage, 'uninstall.cmd'), '@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0desktop\\uninstall-windows.ps1" %*\r\nset "GAUGE_EXIT=%ERRORLEVEL%"\r\nif not "%GAUGE_EXIT%"=="0" pause\r\nexit /b %GAUGE_EXIT%\r\n')
  writeFileSync(join(stage, 'README.txt'), `Gauge ${version} - Windows x64\r\n\r\nExtract the entire ZIP, then double-click install.cmd. No Node.js is needed.\r\nGauge opens after installation and appears in the Start menu and Installed Apps. No desktop shortcut is created.\r\nUse uninstall.cmd or Windows Installed Apps to remove it.\r\n\r\nTo run without installing, open app\\Gauge.exe.\r\nmacOS support is experimental and distributed from source for now.\r\n`)
  const result = spawnSync(join(process.env.WINDIR, 'System32', 'tar.exe'), ['-a', '-c', '-f', archive, '-C', stage, '.'], { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('Windows release archive failed.')
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(archive)) hash.update(chunk)
  writeFileSync(`${archive}.sha256`, `${hash.digest('hex')}  ${basename(archive)}\n`)
  console.log(`Windows release: ${archive}`)
} finally {
  if (dirname(resolve(stage)) === resolve(build) && basename(stage).startsWith('windows-release-')) rmSync(stage, { recursive: true, force: true })
}
