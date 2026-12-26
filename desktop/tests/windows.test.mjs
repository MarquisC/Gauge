import { test } from 'node:test'
import assert from 'node:assert/strict'
import koffi from 'koffi'
import { percent, windowsReading, batteryStatus, hidPercent, powerRequest, parsePower, aresonReceivers, receiverLabel,
  guidBytes, guidString, propertyValue, keys, classicProtocol, leProtocol } from '../adapters/windows/protocol.mjs'
import { scanBluetooth, scanUsb } from '../adapters/windows/scan.mjs'
import { WindowsNative } from '../adapters/windows/native.mjs'

const container = '{12345678-1234-4321-8888-123456789abc}'
const endpoint = (id, properties = {}) => ({ id, properties: { [keys.name]: 'Test device', [keys.connected]: true,
  [keys.protocol]: classicProtocol, [keys.container]: container, ...properties } })
function bluetoothApi(endpoints) {
  return { objects: type => type === 5 ? endpoints : [], objectProperties: type => type === 5 ? { [keys.connected]: true } : {},
    batteryInterfaces: () => [], gattBattery: () => null }
}
const input = '\\\\?\\hid#vid_25a7&pid_fa07&mi_01&col05#7&abc&0&0004#{guid}'
const feature = input.replace('col05', 'col07')
const usbInstance = 'USB\\VID_046D&PID_C548\\ABC'
function usbApi(overrides = {}) {
  return { interfaces: () => [], usbInstances: () => [], nodeProperty: () => 'USB Device', parentInstance: () => null,
    aresonBattery: () => null, mouseName: () => 'Redragon M913', hidReadings: () => [], ...overrides }
}

test('Windows battery fields preserve zero, reject invalid values, and decode charging', () => {
  assert.equal(percent(0), 0); assert.equal(percent(100), 100)
  for (const value of [null, undefined, -1, 101, 255, '80', NaN]) assert.equal(percent(value), null)
  assert.equal(windowsReading({ [keys.battery]: 50, [keys.life]: 60, [keys.combined]: 187 }), 50)
  assert.equal(windowsReading({ [keys.life]: 60, [keys.combined]: 187 }), 60)
  assert.equal(windowsReading({ [keys.combined]: 187 }), 87)
  assert.equal(windowsReading({ [keys.combined]: 0 }), 0)
  assert.equal(windowsReading({ [keys.combined]: 255 }), null)
})

test('Bluetooth Battery Level Status honors presence, flags, and optional identifier', () => {
  assert.equal(batteryStatus([2, 33, 0, 84]), 84)
  assert.equal(batteryStatus([3, 65, 0, 9, 0, 12]), 12)
  assert.equal(batteryStatus([2, 65, 0, 0]), 0)
  assert.equal(batteryStatus([2, 0, 0, 75]), null)
  assert.equal(batteryStatus([3, 33, 0, 42]), null)
  assert.equal(batteryStatus([0, 33, 0, 42]), null)
})

test('Areson queries only matching collection pairs and validates replies', () => {
  assert.deepEqual([...powerRequest()], [8, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x49])
  const report = Buffer.from([9, 4, 0, 0, 0, 2, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x3e])
  assert.equal(parsePower(report), 80)
  report[16]++; assert.equal(parsePower(report), null)
  report[6] = 11; report[16] = 0x3b; assert.equal(parsePower(report), null)
  report[6] = 0; report[16] = 0x46; assert.equal(parsePower(report), 0)
  assert.equal(parsePower([9, 4, 0]), null)
  assert.deepEqual(aresonReceivers([input, feature]), [{ key: 'usb:25a7:fa07:7&abc&0', input, feature }])
  assert.deepEqual(aresonReceivers([input, feature.replace('fa07', '0000')]), [])
})

test('standard HID battery scaling honors declared signed ranges and null readings', () => {
  assert.equal(hidPercent(128, 0, 255, 8), 50)
  assert.equal(hidPercent(80, 0, 100, 8), 80)
  assert.equal(hidPercent(0, 0, 100, 8), 0)
  assert.equal(hidPercent(255, 0, 100, 8), null)
  assert.equal(hidPercent(10, 0, 0, 8), null)
  assert.equal(hidPercent(128, -128, 127, 8), 0)
  assert.equal(hidPercent(0xffffffff, 0, 0xffffffff, 32), 100)
})

test('Windows GUIDs and property buffers decode without treating missing values as zero', () => {
  assert.equal(guidString(guidBytes(container)), container)
  assert.equal(guidBytes(container).toString('hex'), '78563412341221438888123456789abc')
  assert.throws(() => guidBytes('invalid'))
  assert.equal(propertyValue(0x11, Buffer.from([255])), true)
  assert.equal(propertyValue(0x11, Buffer.from([0])), false)
  assert.equal(propertyValue(0x0d, guidBytes(container)), container)
  assert.equal(propertyValue(0x12, Buffer.from('Beats Pill\0', 'utf16le')), 'Beats Pill')
  assert.equal(propertyValue(3, Buffer.from([80])), 80)
  assert.equal(propertyValue(7, Buffer.alloc(1)), null)
  assert.equal(propertyValue(0x17, Buffer.alloc(4)), null)
})

test('Bluetooth merges Classic/LE endpoints and excludes disconnected or unrelated endpoints', () => {
  const api = bluetoothApi([endpoint('classic', { [keys.name]: ' ' }), endpoint('le', { [keys.protocol]: leProtocol, [keys.battery]: 0 }),
    endpoint('off', { [keys.container]: '{00000000-0000-0000-0000-000000000001}', [keys.connected]: false }),
    endpoint('network', { [keys.protocol]: 'network' })])
  const snapshot = scanBluetooth(api)
  assert.equal(snapshot.devices.length, 1)
  assert.equal(snapshot.devices[0].key, container)
  assert.equal(snapshot.devices[0].name, 'Test device')
  assert.equal(snapshot.devices[0].level, 0)
  assert.equal(snapshot.devices[0].source, 'Windows')
})

test('Bluetooth falls back to container properties and a single GATT battery service', () => {
  const api = bluetoothApi([endpoint('le', { [keys.protocol]: leProtocol })])
  api.objectProperties = type => type === 5 ? { [keys.connected]: true } : { [keys.combined]: 165 }
  assert.equal(scanBluetooth(api).devices[0].level, 65)
  api.objectProperties = type => type === 5 ? { [keys.connected]: true } : {}
  api.batteryInterfaces = () => [{ path: 'battery', container }]
  api.gattBattery = () => 42
  assert.equal(scanBluetooth(api).devices[0].source, 'Bluetooth LE')
  assert.equal(scanBluetooth(api).devices[0].level, 42)
  api.batteryInterfaces = () => [{ path: 'one', container }, { path: 'two', container }]
  api.gattBattery = () => assert.fail('Ambiguous services must not be queried')
  assert.equal(scanBluetooth(api).devices[0].level, null)
})

test('individual refresh preserves other timestamps and disconnects do not receive fresh readings', () => {
  const api = bluetoothApi([endpoint('connected')])
  const old = { key: container, name: 'Test device', level: 25, connected: true, refreshedAt: '2026-01-01T00:00:00Z' }
  assert.deepEqual(scanBluetooth(api, { target: 'another', previous: [old] }).devices, [old])
  api.objectProperties = () => ({ [keys.connected]: false })
  assert.deepEqual(scanBluetooth(api).devices, [])
})

test('USB discovery ignores unrelated devices and reports only unambiguous standard batteries', () => {
  assert.equal(receiverLabel('046D:C548', 'USB Device'), 'Logi Bolt Receiver')
  assert.equal(receiverLabel('1234:5678', 'Wireless Headset Receiver'), 'Wireless Headset Receiver')
  assert.equal(receiverLabel('13D3:3602', 'Bluetooth Adapter'), null)
  assert.equal(receiverLabel('0B05:19AF', 'AURA LED Controller'), null)
  const api = usbApi({ interfaces: () => ['hid'], usbInstances: () => [usbInstance], parentInstance: () => usbInstance,
    hidReadings: () => [50] })
  const snapshot = scanUsb(api)
  assert.equal(snapshot.devices[0].level, 50)
  assert.equal(snapshot.usbReceivers[0].status, 'Battery Supported')
  api.hidReadings = () => [50, 90]
  assert.deepEqual(scanUsb(api).devices, [])
  assert.equal(scanUsb(api).usbReceivers[0].status, 'Battery Not Reported')
})

test('Areson sleeping mice stay offline; targeted refresh preserves other devices', () => {
  const api = usbApi({ interfaces: () => [input, feature] })
  assert.deepEqual(scanUsb(api).devices, [])
  api.aresonBattery = () => 80
  const first = scanUsb(api)
  assert.equal(first.devices[0].name, 'Redragon M913')
  api.aresonBattery = () => assert.fail('Untargeted receiver must retain its last reading')
  assert.deepEqual(scanUsb(api, { target: 'other', previous: first.devices }).devices, first.devices)
})

test('native device query decodes x64 property records and frees Windows-owned buffers', () => {
  const api = Object.create(WindowsNative.prototype)
  api.propertyKeys = new Map()
  const allocated = []
  const memory = buffer => {
    const pointer = koffi.alloc('uint8_t', buffer.length)
    koffi.encode(pointer, 'uint8_t', buffer, buffer.length)
    allocated.push(pointer); return pointer
  }
  let freed = false
  try {
    const value = memory(Buffer.from([80])), name = memory(Buffer.from('fixture\0', 'utf16le'))
    const property = Buffer.alloc(48); api.key(keys.battery).copy(property)
    property.writeUInt32LE(3, 32); property.writeUInt32LE(1, 36); property.writeBigUInt64LE(value, 40)
    const properties = memory(property), object = Buffer.alloc(32)
    object.writeUInt32LE(5, 0); object.writeBigUInt64LE(name, 8); object.writeUInt32LE(1, 16); object.writeBigUInt64LE(properties, 24)
    const objects = memory(object)
    api.call = (library, signature, ...args) => {
      if (signature.includes('DevGetObjects(')) { args[6][0] = 1; args[7][0] = objects; return 0 }
      if (signature.includes('DevFreeObjects(')) { freed = true; return }
      assert.fail(signature)
    }
    assert.deepEqual(api.objects(5, [keys.battery]), [{ id: 'fixture', properties: { [keys.battery]: 80 } }])
    assert.equal(freed, true)
  } finally { allocated.forEach(pointer => koffi.free(pointer)) }
})

test('Windows interface paths map back to the device instance without changing identity', () => {
  const api = Object.create(WindowsNative.prototype)
  assert.equal(api.instanceFromPath(input), 'hid\\vid_25a7&pid_fa07&mi_01&col05\\7&abc&0&0004')
})
