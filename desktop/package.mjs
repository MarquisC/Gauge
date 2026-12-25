import { packager } from '@electron/packager'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { normalizeRepository, publicRepository } from './sprite-request.mjs'

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..')
const require = createRequire(import.meta.url)
export const appName = 'Gauge'
export const productId = 'com.transductive.gauge.desktop'
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
export const version = manifest.version

function run(file, args) {
  const result = spawnSync(file, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${basename(file)} failed.`)
}

function macIcon(stage) {
  const iconset = join(stage, 'Gauge.iconset')
  mkdirSync(iconset)
  const source = join(root, 'art', 'GaugeIcon.png')
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const file = join(iconset, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`)
      execFileSync('/usr/bin/sips', ['-z', String(size * scale), String(size * scale), source, '--out', file], { stdio: 'ignore' })
    }
  }
  const result = join(stage, 'Gauge.icns')
  run('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', result])
  return result
}

export async function packageDesktop() {
  if (!['win32', 'darwin'].includes(process.platform)) throw new Error('Gauge packages Windows and macOS builds.')
  if (process.platform === 'win32' && process.arch !== 'x64') throw new Error('The Windows Bluetooth adapter currently targets x64.')
  run(process.execPath, [join(here, 'build.mjs')])
  const build = join(root, 'build')
  mkdirSync(build, { recursive: true })
  const temporary = mkdtempSync(join(build, 'desktop-source-'))
  const stage = join(temporary, 'app')
  mkdirSync(join(stage, 'desktop', 'adapters'), { recursive: true })
  try {
    for (const file of ['main.mjs', 'preload.cjs', 'catalog.mjs', 'model.mjs', 'sprite-request.mjs', 'updates.mjs']) {
      cpSync(join(here, file), join(stage, 'desktop', file))
    }
    for (const file of ['index.mjs', 'windows.mjs', 'macos.mjs']) cpSync(join(here, 'adapters', file), join(stage, 'desktop', 'adapters', file))
    cpSync(join(here, 'renderer'), join(stage, 'desktop', 'renderer'), { recursive: true })
    mkdirSync(join(stage, 'art'))
    for (const file of ['DeviceSprites.png', 'GaugeIcon.png']) cpSync(join(root, 'art', file), join(stage, 'art', file))
    if (process.platform === 'win32') {
      cpSync(join(here, 'adapters', 'windows'), join(stage, 'desktop', 'adapters', 'windows'), { recursive: true })
      // Only ship the selected runtime binding, not build tools or other platforms.
      const binary = `@koromix/koffi-win32-${process.arch}`
      mkdirSync(join(stage, 'node_modules', '@koromix'), { recursive: true })
      cpSync(dirname(require.resolve('koffi')), join(stage, 'node_modules', 'koffi'), { recursive: true })
      cpSync(dirname(require.resolve(`${binary}/package.json`)), join(stage, 'node_modules', binary), { recursive: true })
    }
    const repository = normalizeRepository(process.env.GAUGE_REPOSITORY_URL) ?? publicRepository
    writeFileSync(join(stage, 'repository.json'), JSON.stringify({ url: repository }))
    let revision = process.env.GAUGE_SOURCE_REVISION
    if (!revision) {
      try { revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch {}
    }
    writeFileSync(join(stage, 'gauge-install.json'), JSON.stringify({ product: productId, version, revision: /^[a-f0-9]{40}$/i.test(revision ?? '') ? revision.toLowerCase() : null }))
    writeFileSync(join(stage, 'package.json'), JSON.stringify({ name: 'gauge', productName: appName, version, main: 'desktop/main.mjs', author: 'Transductive', license: 'MIT',
      ...(process.platform === 'win32' ? { dependencies: { koffi: manifest.dependencies.koffi } } : {}) }, null, 2))
    cpSync(join(root, 'LICENSE'), join(stage, 'LICENSE'))
    const icon = process.platform === 'win32' ? join(build, 'Gauge.ico') : macIcon(temporary)
    const packages = await packager({ dir: stage, out: join(build, 'desktop-packages'), name: appName, executableName: appName,
      platform: process.platform, arch: process.arch, electronVersion: manifest.devDependencies.electron, icon,
      appBundleId: productId, appVersion: version, overwrite: true, asar: false, prune: false })
    const bundle = process.platform === 'darwin' ? join(packages[0], `${appName}.app`) : packages[0]
    if (process.platform === 'darwin') run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle])
    console.log(`Packaged ${bundle}`)
    return bundle
  } finally {
    if (dirname(resolve(temporary)) === resolve(build) && basename(temporary).startsWith('desktop-source-')) {
      rmSync(temporary, { recursive: true, force: true })
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) await packageDesktop()
