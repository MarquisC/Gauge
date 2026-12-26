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

export async function packageDesktop() {
  if (process.platform !== 'win32') throw new Error('Build Gauge on Windows.')
  if (process.arch !== 'x64') throw new Error('The Windows Bluetooth adapter currently targets x64.')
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
    for (const file of ['index.mjs', 'windows.mjs']) cpSync(join(here, 'adapters', file), join(stage, 'desktop', 'adapters', file))
    cpSync(join(here, 'renderer'), join(stage, 'desktop', 'renderer'), { recursive: true })
    mkdirSync(join(stage, 'art'))
    for (const file of ['DeviceSprites.png', 'GaugeIcon.png']) cpSync(join(root, 'art', file), join(stage, 'art', file))
    cpSync(join(here, 'adapters', 'windows'), join(stage, 'desktop', 'adapters', 'windows'), { recursive: true })
    // Only ship the selected runtime binding, not build tools or other platforms.
    const binary = `@koromix/koffi-win32-${process.arch}`
    mkdirSync(join(stage, 'node_modules', '@koromix'), { recursive: true })
    const koffiSource = dirname(require.resolve('koffi'))
    const koffiTarget = join(stage, 'node_modules', 'koffi')
    for (const file of ['package.json', 'LICENSE.txt', 'index.js', 'index.cjs', 'index.d.ts', 'indirect.js', 'indirect.cjs',
      'src/koffi/index.js', 'src/koffi/index.cjs', 'src/koffi/indirect.js', 'src/koffi/indirect.cjs', 'src/koffi/src/static.js', 'src/koffi/src/static.cjs']) {
      const destination = join(koffiTarget, file)
      mkdirSync(dirname(destination), { recursive: true })
      cpSync(join(koffiSource, file), destination)
    }
    const bindingSource = dirname(require.resolve(`${binary}/package.json`))
    const bindingTarget = join(stage, 'node_modules', binary)
    mkdirSync(join(bindingTarget, 'win32_x64'), { recursive: true })
    for (const file of ['package.json', 'index.js', 'win32_x64/koffi.node']) cpSync(join(bindingSource, file), join(bindingTarget, file))
    const repository = normalizeRepository(process.env.GAUGE_REPOSITORY_URL) ?? publicRepository
    writeFileSync(join(stage, 'repository.json'), JSON.stringify({ url: repository }))
    let revision = process.env.GAUGE_SOURCE_REVISION
    if (!revision) {
      try { revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch {}
    }
    writeFileSync(join(stage, 'gauge-install.json'), JSON.stringify({ product: productId, version, revision: /^[a-f0-9]{40}$/i.test(revision ?? '') ? revision.toLowerCase() : null }))
    writeFileSync(join(stage, 'package.json'), JSON.stringify({ name: 'gauge', productName: appName, version, main: 'desktop/main.mjs', author: 'Transductive', license: 'MIT',
      dependencies: { koffi: manifest.dependencies.koffi } }, null, 2))
    cpSync(join(root, 'LICENSE'), join(stage, 'LICENSE'))
    const icon = join(build, 'Gauge.ico')
    const packages = await packager({ dir: stage, out: join(build, 'desktop-packages'), name: appName, executableName: appName,
      platform: 'win32', arch: 'x64', electronVersion: manifest.devDependencies.electron, icon,
      appVersion: version, overwrite: true, asar: false, prune: false })
    const bundle = packages[0]
    console.log(`Packaged ${bundle}`)
    return bundle
  } finally {
    if (dirname(resolve(temporary)) === resolve(build) && basename(temporary).startsWith('desktop-source-')) {
      rmSync(temporary, { recursive: true, force: true })
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) await packageDesktop()
