import { keys, classicProtocol, leProtocol, windowsReading, physicalUsb, receiverLabel, aresonReceivers } from './protocol.mjs'

const powerKeys = [keys.battery, keys.life, keys.combined]
const normalizedContainer = value => typeof value === 'string' && /^\{[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\}$/i.test(value) &&
  value !== '{00000000-0000-0000-0000-000000000000}' ? value.toLowerCase() : null
const retained = (key, target, previous) => target && target !== key ? previous.find(device => device.key === key && device.connected) : null

export function scanBluetooth(api, { target = null, previous = [] } = {}) {
  const result = { devices: [], warnings: [], radio: 'Unknown' }, devices = new Map()
  const endpoints = []
  for (const protocol of [classicProtocol, leProtocol]) {
    try {
      endpoints.push(...api.objects(5, [keys.name, keys.connected, keys.protocol, keys.container, ...powerKeys],
        { [keys.protocol]: protocol, [keys.connected]: true }))
    } catch { result.warnings.push(`${protocol === classicProtocol ? 'Bluetooth Classic' : 'Bluetooth LE'} devices could not be read.`) }
  }
  for (const endpoint of endpoints) {
    const p = endpoint.properties, protocol = String(p[keys.protocol] ?? '').toLowerCase()
    if (p[keys.connected] !== true || ![classicProtocol, leProtocol].includes(protocol)) continue
    const container = normalizedContainer(p[keys.container]), key = container ?? endpoint.id
    const name = typeof p[keys.name] === 'string' ? p[keys.name].trim() : ''
    const device = devices.get(key) ?? { key, name: name || 'Unnamed device', level: null, source: null, container, endpoints: [], le: false }
    if (device.name === 'Unnamed device' && name) device.name = name
    device.endpoints.push(endpoint.id)
    device.le ||= protocol === leProtocol
    const level = windowsReading(p)
    if (level !== null) { device.level = level; device.source = 'Windows' }
    devices.set(key, device)
  }
  if (devices.size) result.radio = 'On'
  let nodes = null, services = null
  for (const device of devices.values()) {
    const old = retained(device.key, target, previous)
    if (old) { result.devices.push({ ...old }); continue }
    if (device.level === null && device.container) {
      try {
        nodes ??= api.objects(3, [keys.nodeContainer, ...powerKeys])
        const readings = nodes.filter(node => normalizedContainer(node.properties[keys.nodeContainer]) === device.container)
          .map(node => windowsReading(node.properties)).filter(value => value !== null)
        device.level = readings[0] ?? windowsReading(api.objectProperties(2, device.container, powerKeys))
        if (device.level !== null) device.source = 'Windows'
      } catch { result.warnings.push('Some Windows battery properties could not be read.') }
    }
    if (device.level === null && device.le && device.container) {
      try {
        services ??= api.batteryInterfaces()
        const matching = services.filter(service => normalizedContainer(service.container) === device.container)
        if (matching.length === 1) device.level = api.gattBattery(matching[0].path)
        if (device.level !== null) device.source = 'Bluetooth LE'
      } catch { /* A Bluetooth battery service is optional. */ }
    }
    // A connection can disappear during an uncached battery read.
    const connected = device.endpoints.some(id => api.objectProperties(5, id, [keys.connected])[keys.connected] === true)
    if (connected) result.devices.push({ key: device.key, name: device.name, level: device.level, source: device.source,
      connected: true, refreshedAt: new Date().toISOString() })
  }
  result.warnings = [...new Set(result.warnings)]
  return result
}

export function scanUsb(api, { target = null, previous = [] } = {}) {
  const result = { devices: [], usbReceivers: [], warnings: [] }
  const paths = api.interfaces('{4d1e55b2-f16f-11cf-88cb-001111000030}')
  for (const receiver of aresonReceivers(paths)) {
    const info = { name: '2.4G Wireless Receiver', id: '25A7:FA07', status: 'Awaiting Battery Reading' }
    result.usbReceivers.push(info)
    const old = retained(receiver.key, target, previous)
    if (old) { result.devices.push({ ...old }); info.name = old.name; info.status = 'Battery Supported'; continue }
    const level = api.aresonBattery(receiver)
    if (level === null) continue
    let name = '2.4G Wireless Mouse'
    try { name = api.mouseName() } catch { /* An installed vendor utility is only a model hint. */ }
    result.devices.push({ key: receiver.key, name, level, source: '2.4 GHz USB', connected: true, refreshedAt: new Date().toISOString() })
    info.name = name; info.status = 'Battery Supported'
  }
  const receivers = new Map()
  for (const instance of api.usbInstances()) {
    const match = instance.match(physicalUsb)
    if (!match) continue
    const id = `${match[1]}:${match[2]}`.toUpperCase()
    const name = receiverLabel(id, api.nodeProperty(instance, '{540b947e-8b40-45bc-a8a2-6a0b894cbda2} 4') ?? '')
    if (name) receivers.set(instance.toLowerCase(), { instance, id, name, paths: [] })
  }
  for (const path of paths) {
    const parent = api.parentInstance(path, physicalUsb)
    if (parent) receivers.get(parent.toLowerCase())?.paths.push(path)
  }
  for (const receiver of receivers.values()) {
    if (receiver.id === '25A7:FA07' && result.usbReceivers.some(info => info.id === receiver.id)) continue
    const info = { name: receiver.name, id: receiver.id, status: 'Battery Not Reported' }
    result.usbReceivers.push(info)
    if (receiver.id === '25A7:FA07') continue
    const key = `usb:hid:${receiver.instance.toLowerCase()}`, old = retained(key, target, previous)
    if (old) { result.devices.push({ ...old }); info.status = 'Battery Supported'; continue }
    try {
      const readings = api.hidReadings(receiver.paths)
      if (readings.length !== 1) continue
      result.devices.push({ key, name: receiver.name, level: readings[0], source: 'USB HID Battery', connected: true, refreshedAt: new Date().toISOString() })
      info.status = 'Battery Supported'
    } catch { result.warnings.push('A standard USB battery report could not be read.') }
  }
  return result
}
