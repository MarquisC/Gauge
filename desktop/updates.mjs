import { spawn } from 'node:child_process'
import { closeSync, openSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const repository = 'MarquisC/Gauge'
const revisionPattern = /^[a-f0-9]{40}$/i

export async function latestRevision(fetcher = fetch) {
  const response = await fetcher(`https://api.github.com/repos/${repository}/commits/main?check=${Date.now()}`, {
    headers: { Accept: 'application/vnd.github.sha', 'User-Agent': 'Gauge-Desktop', 'Cache-Control': 'no-cache' },
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}.`)
  const revision = (await response.text()).trim().toLowerCase()
  if (!revisionPattern.test(revision)) throw new Error('GitHub returned an invalid source revision.')
  return revision
}

export function updateAvailable(installed, latest) {
  return revisionPattern.test(latest ?? '') && String(installed ?? '').toLowerCase() !== latest.toLowerCase()
}

export async function downloadInstaller(revision, platform, fetcher = fetch) {
  if (!revisionPattern.test(revision)) throw new Error('Invalid Gauge source revision.')
  if (!['win32', 'darwin'].includes(platform)) throw new Error('Updates support Windows and macOS.')
  const name = platform === 'win32' ? 'install-gauge.ps1' : 'install-gauge.sh'
  const response = await fetcher(`https://raw.githubusercontent.com/${repository}/${revision}/${name}`, {
    redirect: 'error', signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw new Error(`Installer download returned HTTP ${response.status}.`)
  return { name, contents: await response.text() }
}

export async function startUpdate(revision, { dataDir, executable, registered = true, platform = process.platform }) {
  const installer = await downloadInstaller(revision, platform)
  const path = join(dataDir, installer.name)
  writeFileSync(path, installer.contents, { mode: 0o600 })
  const logPath = join(dataDir, 'update.log')
  const installDir = platform === 'win32' ? dirname(executable) : resolve(dirname(executable), '..', '..')
  const env = { ...process.env, GAUGE_INSTALL_DIR: installDir, GAUGE_SOURCE_REVISION: revision, GAUGE_NO_LAUNCH: '0', GAUGE_NO_REGISTRATION: registered ? '0' : '1' }
  const command = platform === 'win32' ? join(process.env.SystemRoot || process.env.WINDIR, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : '/bin/bash'
  const args = platform === 'win32' ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path] : [path]
  const log = openSync(logPath, 'w')
  try {
    // Windows PowerShell can exit without executing when started with DETACHED_PROCESS.
    // An unreferenced child with file-backed output can outlive the Windows app.
    const child = spawn(command, args, { cwd: dataDir, env, detached: platform !== 'win32', windowsHide: true, stdio: ['ignore', log, log] })
    child.unref()
    return { child, logPath }
  } finally { closeSync(log) }
}
