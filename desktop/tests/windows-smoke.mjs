import assert from 'node:assert/strict'
import { scan } from '../adapters/windows.mjs'
import { WindowsNative } from '../adapters/windows/native.mjs'
import { keys } from '../adapters/windows/protocol.mjs'

if (process.platform !== 'win32') throw new Error('Run this check on x64 Windows.')
const native = new WindowsNative()
try {
  // Resolve every requested property and enumerate even on a CI host without a radio.
  native.objects(5, Object.values(keys))
  native.objects(3, [keys.nodeContainer, keys.battery, keys.life, keys.combined])
  native.interfaces('{4d1e55b2-f16f-11cf-88cb-001111000030}')
  native.batteryInterfaces()
  native.usbInstances()
  native.mouseName()
} finally { native.dispose() }
const snapshot = await scan()
assert.ok(Array.isArray(snapshot.devices))
assert.ok(Array.isArray(snapshot.usbReceivers))
assert.ok(Array.isArray(snapshot.warnings))
assert.deepEqual(snapshot.warnings, [], 'Device APIs must load and complete on this Windows host')
assert.equal(new Set(snapshot.devices.map(device => device.key)).size, snapshot.devices.length)
for (const device of snapshot.devices) {
  assert.ok(device.key && device.name)
  assert.ok(device.level === null || Number.isInteger(device.level) && device.level >= 0 && device.level <= 100)
  assert.ok(Number.isFinite(Date.parse(device.refreshedAt)))
}
console.log(`Windows adapter passed: ${snapshot.devices.length} devices, ${snapshot.usbReceivers.length} receivers.`)
