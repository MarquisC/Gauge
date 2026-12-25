import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execute = promisify(execFile)

function percentage(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,3})\s*%?$/)
  return match && Number(match[1]) <= 100 ? Number(match[1]) : null
}

// The native System Information utility reports connected devices separately from paired devices.
export function parseSystemProfiler(data, now = new Date().toISOString()) {
  const records = data?.SPBluetoothDataType
  if (!Array.isArray(records)) throw new Error('macOS did not return Bluetooth information.')
  const devices = new Map()
  let radio = 'Unknown'
  for (const record of records) {
    const state = String(record?.controller_properties?.controller_state ?? '').toLowerCase()
    if (state.includes('on')) radio = 'On'
    if (state.includes('off')) radio = 'Off'
    for (const item of record.device_connected ?? []) {
      for (const [name, properties] of Object.entries(item)) {
        if (!properties || typeof properties !== 'object') continue
        const keys = Object.fromEntries(Object.entries(properties).map(([key, value]) => [key.toLowerCase(), value]))
        const identity = keys.device_address || keys.device_identifier || `${name}:${devices.size}`
        const key = `mac:${identity}`
        const level = percentage(keys.device_batterylevelmain ?? keys.device_batterylevel)
        devices.set(key, { key, name, level, source: level === null ? null : 'macOS', refreshedAt: now, connected: true })
      }
    }
  }
  return { devices: [...devices.values()], warnings: [], radio }
}

export async function scan() {
  const { stdout } = await execute('/usr/sbin/system_profiler', ['SPBluetoothDataType', '-json'], { timeout: 18000, maxBuffer: 2 * 1024 * 1024 })
  return parseSystemProfiler(JSON.parse(stdout))
}
