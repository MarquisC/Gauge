import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const mac = { skip: process.platform !== 'darwin' }
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'gauge-setup-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const bundle = join(home, 'package', 'Gauge.app')
  function app(path, name = 'Gauge') {
    const resources = join(path, 'Contents', 'Resources', 'app')
    mkdirSync(resources, { recursive: true })
    mkdirSync(join(path, 'Contents', 'MacOS'), { recursive: true })
    writeFileSync(join(resources, 'gauge-install.json'), JSON.stringify({ product: 'com.transductive.gauge.desktop', version: '0.6.0' }))
    writeFileSync(join(path, 'Contents', 'MacOS', name), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  }
  app(bundle)
  const target = join(home, 'Applications', 'Gauge.app')
  const legacy = join(home, 'Applications', 'Gauge Desktop.app')
  const preferences = join(home, 'Library', 'Application Support', 'Transductive', 'GaugeDesktop', 'state.json')
  mkdirSync(dirname(preferences), { recursive: true })
  writeFileSync(preferences, '{"columns":3}')
  const env = { ...process.env, HOME: home, GAUGE_INSTALL_DIR: '' }
  function setup(command = 'install', args = []) {
    return execFileSync(process.execPath, [join(root, 'desktop', 'setup.mjs'), command,
      ...(command === 'install' ? ['--package', bundle, '--no-launch'] : []), ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  }
  return { home, target, legacy, preferences, env, app, setup }
}

test('macOS installs Gauge, upgrades in place, and uninstalls without losing preferences', mac, t => {
  const f = fixture(t)
  f.setup()
  assert.ok(existsSync(join(f.target, 'Contents', 'MacOS', 'Gauge')))
  assert.equal(existsSync(join(f.home, 'Desktop')), false)
  f.setup()
  f.setup('uninstall')
  assert.equal(existsSync(f.target), false)
  assert.equal(readFileSync(f.preferences, 'utf8'), '{"columns":3}')
})

for (const explicit of [false, true]) {
  test(`macOS migrates the old default app${explicit ? ' when an older updater passes its path' : ''}`, mac, t => {
    const f = fixture(t)
    f.app(f.legacy, 'Gauge Desktop')
    f.setup('install', explicit ? ['--install-dir', f.legacy] : [])
    assert.ok(existsSync(join(f.target, 'Contents', 'MacOS', 'Gauge')))
    assert.equal(existsSync(f.legacy), false)
    assert.equal(readFileSync(f.preferences, 'utf8'), '{"columns":3}')
  })
}

test('macOS keeps custom installation paths and unrelated apps intact', mac, t => {
  const f = fixture(t)
  mkdirSync(f.target, { recursive: true })
  writeFileSync(join(f.target, 'unrelated'), 'keep')
  assert.throws(() => f.setup(), /destination is already occupied/)
  assert.equal(readFileSync(join(f.target, 'unrelated'), 'utf8'), 'keep')
  const custom = join(f.home, 'Custom.app')
  f.setup('install', ['--install-dir', custom])
  assert.ok(existsSync(join(custom, 'Contents', 'MacOS', 'Gauge')))
  f.setup('uninstall', ['--install-dir', custom])
  assert.equal(existsSync(custom), false)
})

test('macOS standalone uninstaller recognizes both app names', mac, t => {
  const f = fixture(t)
  f.app(f.target)
  f.app(f.legacy, 'Gauge Desktop')
  execFileSync('/bin/bash', [join(root, 'uninstall-gauge.sh')], { env: f.env })
  assert.equal(existsSync(f.target), false)
  assert.equal(existsSync(f.legacy), false)
  assert.equal(readFileSync(f.preferences, 'utf8'), '{"columns":3}')
})
