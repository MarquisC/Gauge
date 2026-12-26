import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
if (process.platform !== 'win32') throw new Error('Gauge requires Windows.')
const { default: pngToIco } = await import('png-to-ico')
mkdirSync(join(root, 'build'), { recursive: true })
writeFileSync(join(root, 'build', 'Gauge.ico'), await pngToIco(join(root, 'art', 'GaugeIcon.png')))
console.log('Prepared Gauge icon. Windows devices use the bundled Node binding; no compiler is needed.')
