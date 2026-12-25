import { fork } from 'node:child_process'

function query(category, options, timeout) {
  return new Promise((resolve, reject) => {
    // Use Electron's own Node runtime; no separate compiled device executable.
    const child = fork(new URL('./windows/worker.mjs', import.meta.url), [], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: [],
    })
    let errors = '', settled = false
    const finish = (error, result) => {
      if (settled) return
      settled = true; clearTimeout(deadline)
      if (child.connected) child.disconnect()
      child.kill()
      if (error) reject(error); else resolve(result)
    }
    const deadline = setTimeout(() => finish(new Error(`${category} device query timed out.`)), timeout)
    child.stderr.setEncoding('utf8').on('data', chunk => { errors = (errors + chunk).slice(-4000) })
    child.on('error', error => finish(error))
    child.on('message', message => finish(message.error ? new Error(message.error) : null, message.snapshot))
    child.on('exit', () => finish(new Error(errors.trim() || `${category} device query exited before returning a result.`)))
    child.send({ category, options }, error => { if (error) finish(error) })
  })
}

export async function scan(options = {}) {
  const results = await Promise.allSettled([query('bluetooth', options, 20000), query('usb', options, 10000)])
  const snapshot = { devices: [], usbReceivers: [], warnings: [], radio: 'Unknown' }
  for (const result of results) {
    if (result.status === 'rejected') { snapshot.warnings.push(result.reason.message); continue }
    snapshot.devices.push(...result.value.devices)
    snapshot.usbReceivers.push(...result.value.usbReceivers ?? [])
    snapshot.warnings.push(...result.value.warnings)
    if (result.value.radio) snapshot.radio = result.value.radio
  }
  return snapshot
}
