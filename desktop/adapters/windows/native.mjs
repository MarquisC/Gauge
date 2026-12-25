import koffi from 'koffi'
import { join } from 'node:path'
import { guidBytes, guidString, propertyValue, hidPercent, powerRequest, parsePower, batteryStatus, percent, batteryService, keys } from './protocol.mjs'

// Windows x64 ABI layouts: devpropdef.h, devquerydef.h, hidpi.h, bthledef.h.
// All application logic is JavaScript; Koffi ships the Node-API binding.
export class WindowsNative {
  constructor() {
    if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('The Windows device adapter requires x64 Windows.')
    const system = join(process.env.SystemRoot || process.env.WINDIR, 'System32')
    this.libraries = new Map()
    this.functions = new Map()
    this.propertyKeys = new Map()
    this.system = system
    this.com = this.call('ole32', 'int32_t __stdcall CoInitializeEx(void *, uint32_t)', null, 0) >= 0
  }
  call(library, signature, ...args) {
    let fn = this.functions.get(signature)
    if (!fn) {
      if (!this.libraries.has(library)) this.libraries.set(library, koffi.load(join(this.system, `${library}.dll`)))
      fn = this.libraries.get(library).func(signature)
      this.functions.set(signature, fn)
    }
    return fn(...args)
  }
  dispose() { if (this.com) this.call('ole32', 'void __stdcall CoUninitialize()') }
  bytes(pointer, length) {
    if (!pointer || length < 0 || length > 16 * 1024 * 1024) throw new Error('Invalid Windows response buffer.')
    return Buffer.from(koffi.decode(pointer, 'uint8_t', length))
  }
  key(name) {
    if (!this.propertyKeys.has(name)) {
      const key = Buffer.alloc(20), explicit = name.match(/^(\{[\da-f-]+\}) (\d+)$/i)
      if (explicit) { guidBytes(explicit[1]).copy(key); key.writeUInt32LE(Number(explicit[2]), 16) }
      else if (this.call('propsys', 'int32_t __stdcall PSGetPropertyKeyFromName(const char16_t *, _Out_ void *)', name, key) < 0) {
        throw new Error(`Windows property is unavailable: ${name}`)
      }
      this.propertyKeys.set(name, key)
    }
    return this.propertyKeys.get(name)
  }
  requested(names) {
    const buffer = Buffer.alloc(names.length * 32)
    names.forEach((name, index) => this.key(name).copy(buffer, index * 32))
    return buffer
  }
  properties(pointer, count, names) {
    if (count > 10000) throw new Error('Unexpected Windows property count.')
    const lookup = new Map(names.map(name => [this.key(name).toString('hex'), name])), result = {}
    for (let index = 0; index < count; index++) {
      const property = this.bytes(pointer + BigInt(index * 48), 48)
      const name = lookup.get(property.subarray(0, 20).toString('hex'))
      const size = property.readUInt32LE(36), data = property.readBigUInt64LE(40)
      if (name && data && size && size <= 65536) result[name] = propertyValue(property.readUInt32LE(32), this.bytes(data, size))
    }
    return result
  }
  objects(type, names, filters = {}) {
    const count = [0], objects = [null], allocated = []
    try {
      const entries = Object.entries(filters), expressions = Buffer.alloc(entries.length * 56)
      entries.forEach(([name, value], index) => {
        const offset = index * 56, boolean = typeof value === 'boolean'
        const data = boolean ? Buffer.from([value ? 255 : 0]) : guidBytes(value)
        const pointer = koffi.alloc('uint8_t', data.length)
        allocated.push(pointer); koffi.encode(pointer, 'uint8_t', data, data.length)
        expressions.writeUInt32LE(2, offset) // DEVPROP_OPERATOR_EQUALS; adjacent predicates are ANDed.
        this.key(name).copy(expressions, offset + 8)
        expressions.writeUInt32LE(boolean ? 0x11 : 0x0d, offset + 40)
        expressions.writeUInt32LE(data.length, offset + 44)
        expressions.writeBigUInt64LE(pointer, offset + 48)
      })
      const hr = this.call('cfgmgr32', 'int32_t __stdcall DevGetObjects(uint32_t, uint32_t, uint32_t, const void *, uint32_t, const void *, _Out_ uint32_t *, _Out_ void **)',
        type, 0, names.length, this.requested(names), entries.length, entries.length ? expressions : null, count, objects)
      if (hr < 0) throw new Error(`Windows device enumeration failed (0x${(hr >>> 0).toString(16)}).`)
      try {
        if (count[0] > 100000) throw new Error('Unexpected Windows device count.')
        return Array.from({ length: count[0] }, (_, index) => {
          const item = this.bytes(objects[0] + BigInt(index * 32), 32)
          return { id: koffi.decode(item.readBigUInt64LE(8), 'char16_t', -1),
            properties: this.properties(item.readBigUInt64LE(24), item.readUInt32LE(16), names) }
        })
      } finally { this.call('cfgmgr32', 'void __stdcall DevFreeObjects(uint32_t, const void *)', count[0], objects[0]) }
    } finally { allocated.forEach(pointer => koffi.free(pointer)) }
  }
  objectProperties(type, id, names) {
    const count = [0], properties = [null]
    const hr = this.call('cfgmgr32', 'int32_t __stdcall DevGetObjectProperties(uint32_t, const char16_t *, uint32_t, uint32_t, const void *, _Out_ uint32_t *, _Out_ void **)',
      type, id, 0, names.length, this.requested(names), count, properties)
    if (hr < 0) return {}
    try { return this.properties(properties[0], count[0], names) }
    finally { this.call('cfgmgr32', 'void __stdcall DevFreeObjectProperties(uint32_t, const void *)', count[0], properties[0]) }
  }
  multiString(sizeCall, readCall) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const length = [0]
      if (sizeCall(length) !== 0 || !length[0] || length[0] > 1024 * 1024) return []
      const buffer = Buffer.alloc(length[0] * 2)
      const status = readCall(buffer, length[0])
      if (status === 0) return buffer.toString('utf16le').split('\0').filter(Boolean)
      if (status !== 0x1a) return [] // CR_BUFFER_SMALL: device list changed.
    }
    return []
  }
  interfaces(guid) {
    const bytes = guidBytes(guid)
    return this.multiString(
      length => this.call('cfgmgr32', 'uint32_t __stdcall CM_Get_Device_Interface_List_SizeW(_Out_ uint32_t *, const void *, const char16_t *, uint32_t)', length, bytes, null, 0),
      (buffer, length) => this.call('cfgmgr32', 'uint32_t __stdcall CM_Get_Device_Interface_ListW(const void *, const char16_t *, _Out_ void *, uint32_t, uint32_t)', bytes, null, buffer, length, 0))
  }
  usbInstances() {
    return this.multiString(
      length => this.call('cfgmgr32', 'uint32_t __stdcall CM_Get_Device_ID_List_SizeW(_Out_ uint32_t *, const char16_t *, uint32_t)', length, 'USB', 0x101),
      (buffer, length) => this.call('cfgmgr32', 'uint32_t __stdcall CM_Get_Device_ID_ListW(const char16_t *, _Out_ void *, uint32_t, uint32_t)', 'USB', buffer, length, 0x101))
  }
  locate(instance) {
    const node = [0]
    return this.call('cfgmgr32', 'uint32_t __stdcall CM_Locate_DevNodeW(_Out_ uint32_t *, const char16_t *, uint32_t)', node, instance, 0) === 0 ? node[0] : null
  }
  instanceFromPath(path) {
    const parts = path.replace(/^\\\\\?\\/, '').split('#')
    return parts.length >= 3 ? parts.slice(0, 3).join('\\') : null
  }
  parentInstance(path, match) {
    const instance = this.instanceFromPath(path)
    let node = instance && this.locate(instance)
    for (let depth = 0; node != null && depth < 8; depth++) {
      const buffer = Buffer.alloc(1024)
      if (this.call('cfgmgr32', 'uint32_t __stdcall CM_Get_Device_IDW(uint32_t, _Out_ void *, uint32_t, uint32_t)', node, buffer, 512, 0) === 0) {
        const id = buffer.toString('utf16le').split('\0')[0]
        if (match.test(id)) return id
      }
      const parent = [0]
      node = this.call('cfgmgr32', 'uint32_t __stdcall CM_Get_Parent(_Out_ uint32_t *, uint32_t, uint32_t)', parent, node, 0) === 0 ? parent[0] : null
    }
    return null
  }
  nodeProperty(instance, name) {
    const node = this.locate(instance)
    if (node == null) return null
    const size = [0], type = [0], key = this.key(name)
    const signature = 'uint32_t __stdcall CM_Get_DevNode_PropertyW(uint32_t, const void *, _Out_ uint32_t *, _Out_ void *, _Inout_ uint32_t *, uint32_t)'
    this.call('cfgmgr32', signature, node, key, type, null, size, 0)
    if (!size[0] || size[0] > 65536) return null
    const buffer = Buffer.alloc(size[0])
    return this.call('cfgmgr32', signature, node, key, type, buffer, size, 0) === 0 ? propertyValue(type[0], buffer.subarray(0, size[0])) : null
  }
  open(path, access = 0, flags = 0) {
    const handle = this.call('kernel32', 'void * __stdcall CreateFileW(const char16_t *, uint32_t, uint32_t, void *, uint32_t, uint32_t, void *)', path, access, 3, null, 3, flags, null)
    return handle && handle !== 0xffffffffffffffffn ? handle : null
  }
  close(handle) { if (handle) this.call('kernel32', 'int __stdcall CloseHandle(void *)', handle) }
  hidReadings(paths) {
    const readings = []
    for (const path of paths) {
      const handle = this.open(path), data = [null]
      if (!handle) continue
      try {
        if (!this.call('hid', 'uint8_t __stdcall HidD_GetPreparsedData(void *, _Out_ void **)', handle, data)) continue
        const caps = Buffer.alloc(64)
        if (this.call('hid', 'int32_t __stdcall HidP_GetCaps(void *, _Out_ void *)', data[0], caps) !== 0x110000) continue
        const before = readings.length
        for (const [type, lengthOffset, countOffset] of [[2, 8, 60], [0, 4, 48]]) {
          if (readings.length > before) break
          const length = caps.readUInt16LE(lengthOffset), count = [caps.readUInt16LE(countOffset)]
          if (!length || !count[0]) continue
          const values = Buffer.alloc(count[0] * 72)
          if (this.call('hid', 'int32_t __stdcall HidP_GetSpecificValueCaps(int, uint16_t, uint16_t, uint16_t, _Out_ void *, _Inout_ uint16_t *, void *)', type, 6, 0, 0x20, values, count, data[0]) !== 0x110000) continue
          for (let index = 0; index < count[0]; index++) {
            const cap = values.subarray(index * 72, (index + 1) * 72)
            if (cap.readUInt16LE(20) !== 1) continue
            const report = Buffer.alloc(length), raw = [0]; report[0] = cap[2]
            const method = type === 2 ? 'HidD_GetFeature' : 'HidD_GetInputReport'
            if (!this.call('hid', `uint8_t __stdcall ${method}(void *, _Inout_ void *, uint32_t)`, handle, report, length)) continue
            if (this.call('hid', 'int32_t __stdcall HidP_GetUsageValue(int, uint16_t, uint16_t, uint16_t, _Out_ uint32_t *, void *, const void *, uint32_t)', type, 6, cap.readUInt16LE(6), 0x20, raw, data[0], report, length) !== 0x110000) continue
            const level = hidPercent(raw[0], cap.readInt32LE(40), cap.readInt32LE(44), cap.readUInt16LE(18))
            if (level !== null) readings.push(level)
          }
        }
      } finally {
        if (data[0]) this.call('hid', 'uint8_t __stdcall HidD_FreePreparsedData(void *)', data[0])
        this.close(handle)
      }
    }
    return readings
  }
  readReport(handle, timeout) {
    const event = this.call('kernel32', 'void * __stdcall CreateEventW(void *, int, int, const char16_t *)', null, 1, 0, null)
    if (!event) return null
    // Overlapped I/O retains these pointers after ReadFile returns.
    const buffer = koffi.alloc('uint8_t', 17), operation = koffi.alloc('uint8_t', 32)
    const header = Buffer.alloc(32); header.writeBigUInt64LE(event, 24)
    koffi.encode(operation, 'uint8_t', header, 32)
    const read = [0]
    try {
      if (!this.call('kernel32', 'int __stdcall ReadFile(void *, void *, uint32_t, _Out_ uint32_t *, void *)', handle, buffer, 17, read, operation)) {
        if (this.call('kernel32', 'uint32_t __stdcall GetLastError()') !== 997) return null
        const wait = this.call('kernel32', 'uint32_t __stdcall WaitForSingleObject(void *, uint32_t)', event, Math.max(0, timeout))
        if (wait !== 0) this.call('kernel32', 'int __stdcall CancelIoEx(void *, void *)', handle, operation)
        const complete = this.call('kernel32', 'int __stdcall GetOverlappedResult(void *, void *, _Out_ uint32_t *, int)', handle, operation, read, 1)
        if (wait !== 0 || !complete) return null
      }
      return read[0] === 17 ? this.bytes(buffer, 17) : null
    } finally { koffi.free(operation); koffi.free(buffer); this.close(event) }
  }
  aresonBattery(receiver) {
    const feature = this.open(receiver.feature), input = this.open(receiver.input, 0x80000000, 0x40000000)
    try {
      if (!feature || !input) return null
      for (let attempt = 0; attempt < 2; attempt++) {
        this.call('hid', 'uint8_t __stdcall HidD_FlushQueue(void *)', input)
        if (!this.call('hid', 'uint8_t __stdcall HidD_SetFeature(void *, const void *, uint32_t)', feature, powerRequest(), 17)) return null
        const deadline = Date.now() + 1800
        while (Date.now() < deadline) {
          const report = this.readReport(input, deadline - Date.now())
          if (!report) break
          const value = parsePower(report)
          if (value !== null) return value
        }
      }
      return null
    } finally { this.close(input); this.close(feature) }
  }
  batteryInterfaces() {
    return this.interfaces(batteryService).map(path => {
      const instance = this.instanceFromPath(path)
      return { path, container: instance ? this.nodeProperty(instance, keys.nodeContainer) : null }
    })
  }
  gattBattery(path) {
    const handle = this.open(path, 0x80000000)
    if (!handle) return null
    try {
      const count = [0]
      const servicesSignature = 'int32_t __stdcall BluetoothGATTGetServices(void *, uint16_t, _Out_ void *, _Out_ uint16_t *, uint32_t)'
      this.call('BluetoothApis', servicesSignature, handle, 0, null, count, 8)
      if (!count[0] || count[0] > 512) return null
      const services = Buffer.alloc(count[0] * 24)
      if (this.call('BluetoothApis', servicesSignature, handle, count[0], services, count, 8) < 0) return null
      const matchesUuid = (data, offset, short) => data[offset] ? data.readUInt16LE(offset + 4) === short :
        guidString(data.subarray(offset + 4, offset + 20)) === `{0000${short.toString(16)}-0000-1000-8000-00805f9b34fb}`
      const matches = Array.from({ length: count[0] }, (_, i) => services.subarray(i * 24, (i + 1) * 24)).filter(service => matchesUuid(service, 0, 0x180f))
      if (matches.length !== 1) return null
      const charsSignature = 'int32_t __stdcall BluetoothGATTGetCharacteristics(void *, const void *, uint16_t, _Out_ void *, _Out_ uint16_t *, uint32_t)'
      this.call('BluetoothApis', charsSignature, handle, matches[0], 0, null, count, 8)
      if (!count[0] || count[0] > 512) return null
      const chars = Buffer.alloc(count[0] * 36)
      if (this.call('BluetoothApis', charsSignature, handle, matches[0], count[0], chars, count, 8) < 0) return null
      for (const id of [0x2a19, 0x2bed]) {
        const characteristic = Array.from({ length: count[0] }, (_, i) => chars.subarray(i * 36, (i + 1) * 36)).find(char => char[29] && matchesUuid(char, 4, id))
        if (!characteristic) continue
        const size = [0], valueSignature = 'int32_t __stdcall BluetoothGATTGetCharacteristicValue(void *, const void *, uint32_t, _Out_ void *, _Out_ uint16_t *, uint32_t)'
        this.call('BluetoothApis', valueSignature, handle, characteristic, 0, null, size, 4)
        if (size[0] < 4 || size[0] > 65535) continue
        const value = Buffer.alloc(size[0])
        if (this.call('BluetoothApis', valueSignature, handle, characteristic, value.length, value, size, 4) < 0) continue
        const length = value.readUInt32LE(0)
        if (length > value.length - 4) continue
        const bytes = value.subarray(4, 4 + length), level = id === 0x2a19 ? (length === 1 ? percent(bytes[0]) : null) : batteryStatus(bytes)
        if (level !== null) return level
      }
      return null
    } finally { this.close(handle) }
  }
  mouseName() {
    const paths = ['SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall']
    for (const hive of [0xffffffff80000001n, 0xffffffff80000002n]) for (const path of paths) {
      const root = [null]
      if (this.call('advapi32', 'int32_t __stdcall RegOpenKeyExW(void *, const char16_t *, uint32_t, uint32_t, _Out_ void **)', hive, path, 0, 0x20019, root) !== 0) continue
      try {
        for (let index = 0; index < 10000; index++) {
          const name = Buffer.alloc(512), length = [256]
          const status = this.call('advapi32', 'int32_t __stdcall RegEnumKeyExW(void *, uint32_t, _Out_ void *, _Inout_ uint32_t *, void *, void *, void *, void *)', root[0], index, name, length, null, null, null, null)
          if (status === 259) break
          if (status !== 0) continue
          const value = Buffer.alloc(2048), size = [value.length], type = [0]
          if (this.call('advapi32', 'int32_t __stdcall RegGetValueW(void *, const char16_t *, const char16_t *, uint32_t, _Out_ uint32_t *, _Out_ void *, _Inout_ uint32_t *)', root[0], name.toString('utf16le', 0, length[0] * 2), 'DisplayName', 2, type, value, size) === 0 &&
            value.toString('utf16le', 0, size[0]).replace(/\0+$/, '').toLowerCase() === 'redragon m913 gaming mouse') return 'Redragon M913'
        }
      } finally { this.call('advapi32', 'int32_t __stdcall RegCloseKey(void *)', root[0]) }
    }
    return '2.4G Wireless Mouse'
  }
}
