import { WindowsNative } from './native.mjs'
import { scanBluetooth, scanUsb } from './scan.mjs'

process.once('message', ({ category, options }) => {
  let api
  try {
    api = new WindowsNative()
    const snapshot = (category === 'bluetooth' ? scanBluetooth : scanUsb)(api, options)
    process.send({ snapshot }, () => process.disconnect())
  } catch (error) {
    process.send({ error: error.message }, () => process.disconnect())
  } finally { api?.dispose() }
})
