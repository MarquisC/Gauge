import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

export async function scan({ target = null, previous = [] } = {}) {
  const executable = join(root, 'build', 'Gauge.Bluetooth.exe')
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let output = '', errors = ''
    const deadline = setTimeout(() => child.kill(), 20000)
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
    child.on('error', error => { clearTimeout(deadline); reject(error) })
    child.on('close', code => {
      clearTimeout(deadline)
      if (code !== 0) return reject(new Error(errors.trim() || 'Windows Bluetooth adapter did not complete.'))
      try { resolve(JSON.parse(output)) } catch (error) { reject(error) }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify({ target, previous }))
  })
}
