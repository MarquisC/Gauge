// Battery interpretation is shared by the native adapter and fixture tests.
export const keys = {
  name: 'System.ItemNameDisplay', connected: 'System.Devices.Aep.IsConnected',
  protocol: 'System.Devices.Aep.ProtocolId', container: 'System.Devices.Aep.ContainerId',
  nodeContainer: 'System.Devices.ContainerId',
  battery: '{104ea319-6ee2-4701-bd47-8ddbf425bbe5} 2',
  life: 'System.Devices.BatteryLife', combined: 'System.Devices.BatteryPlusCharging',
}
export const classicProtocol = '{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}'
export const leProtocol = '{bb7bb05e-5972-42b5-94fc-76eaa7084d49}'
export const batteryService = '{0000180f-0000-1000-8000-00805f9b34fb}'
export const physicalUsb = /^USB\\VID_([0-9A-F]{4})&PID_([0-9A-F]{4})\\/i

export function percent(value) { return Number.isInteger(value) && value >= 0 && value <= 100 ? value : null }
export function windowsReading(properties) {
  const combined = properties[keys.combined]
  return percent(properties[keys.battery]) ?? percent(properties[keys.life]) ??
    (Number.isInteger(combined) && combined >= 0 && combined <= 200 ? percent(combined > 100 ? combined - 100 : combined) : null)
}
export function batteryStatus(data) {
  if (!data || data.length < 3 || !(data[1] & 1)) return null
  const index = data[0] & 1 ? 5 : 3
  return data[0] & 2 && data.length > index ? percent(data[index]) : null
}
export function hidPercent(raw, minimum, maximum, bits) {
  if (!Number.isInteger(raw) || raw < 0 || bits < 1 || bits > 32 || maximum <= minimum || raw >= 2 ** bits) return null
  const value = minimum < 0 && raw >= 2 ** (bits - 1) ? raw - 2 ** bits : raw
  return value < minimum || value > maximum ? null : Math.round((value - minimum) * 100 / (maximum - minimum))
}
export function powerRequest() {
  const report = Buffer.alloc(17)
  report[0] = 8; report[1] = 4; report[16] = 0x49
  return report
}
export function parsePower(report) {
  if (!report || report.length !== 17 || report[0] !== 9 || report[1] !== 4 || report[2] !== 0 || report[5] !== 2 || report[6] > 10) return null
  return (report.reduce((sum, byte) => sum + byte, 0) & 255) === 0x55 ? report[6] * 10 : null
}
export function aresonReceivers(paths) {
  const receivers = new Map()
  for (const path of paths) {
    const match = path.match(/vid_25a7&pid_fa07&mi_01&col(05|07)#([^#]+)&[0-9a-f]{4}#/i)
    if (!match) continue
    const key = `usb:25a7:fa07:${match[2].toLowerCase()}`
    const receiver = receivers.get(key) ?? { key }
    receiver[match[1] === '05' ? 'input' : 'feature'] = path
    receivers.set(key, receiver)
  }
  return [...receivers.values()].filter(receiver => receiver.input && receiver.feature)
}
export function receiverLabel(id, description = '') {
  if (/\bbluetooth\b/i.test(description)) return null
  const known = { '25A7:FA07': '2.4G Wireless Receiver', '046D:C548': 'Logi Bolt Receiver',
    '046D:C52B': 'Logitech Unifying Receiver', '046D:C532': 'Logitech Unifying Receiver', '046D:C534': 'Logitech Nano Receiver',
    '046D:C539': 'Logitech LIGHTSPEED Receiver', '046D:C53D': 'Logitech LIGHTSPEED Receiver', '046D:C547': 'Logitech LIGHTSPEED Receiver' }
  return known[id.toUpperCase()] ?? (/\b(receiver|dongle|transceiver)\b|(?:2[.,]4\s*g(?:hz)?|wireless)\s+(?:keyboard|mouse|headset|headphone|audio)/i.test(description) ? description : null)
}

export function guidBytes(value) {
  const text = String(value).replace(/[{}-]/g, '')
  if (!/^[\da-f]{32}$/i.test(text)) throw new Error('Invalid Windows GUID.')
  const data = Buffer.from(text, 'hex')
  data.subarray(0, 4).reverse(); data.subarray(4, 6).reverse(); data.subarray(6, 8).reverse()
  return data
}
export function guidString(data) {
  if (data.length !== 16) return null
  const bytes = Buffer.from(data)
  bytes.subarray(0, 4).reverse(); bytes.subarray(4, 6).reverse(); bytes.subarray(6, 8).reverse()
  const hex = bytes.toString('hex')
  return `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}}`
}
export function propertyValue(type, data) {
  if (type === 0x12) return data.toString('utf16le').replace(/\0+$/, '')
  if (type === 0x11 && data.length === 1) return data[0] !== 0
  if (type === 0x0d && data.length === 16) return guidString(data)
  const readers = { 2: ['readInt8', 1], 3: ['readUInt8', 1], 4: ['readInt16LE', 2], 5: ['readUInt16LE', 2], 6: ['readInt32LE', 4], 7: ['readUInt32LE', 4] }
  const reader = readers[type]
  return reader && data.length === reader[1] ? data[reader[0]](0) : null
}
