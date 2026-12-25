import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
if (!['win32', 'darwin'].includes(process.platform)) throw new Error('Gauge supports Windows and macOS.')
if (process.platform === 'win32') {
  const { default: pngToIco } = await import('png-to-ico')
  mkdirSync(join(root, 'build'), { recursive: true })
  writeFileSync(join(root, 'build', 'Gauge.ico'), await pngToIco(join(root, 'art', 'GaugeIcon.png')))
  console.log('Prepared Gauge icon. Windows devices use the bundled Node binding; no compiler is needed.')
} else console.log('Using the native macOS Bluetooth System Information adapter.')
