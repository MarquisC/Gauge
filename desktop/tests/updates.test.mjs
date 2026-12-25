import { test } from 'node:test'
import assert from 'node:assert/strict'
import { latestRevision, updateAvailable, downloadInstaller } from '../updates.mjs'

const revision = 'a'.repeat(40)

test('checks the public main revision and distinguishes an installed update', async () => {
  const latest = await latestRevision(async (url, options) => {
    assert.equal(url, 'https://api.github.com/repos/MarquisC/Gauge/commits/main')
    assert.equal(options.headers.Accept, 'application/vnd.github.sha')
    return new Response(`${revision}\n`)
  })
  assert.equal(latest, revision)
  assert.equal(updateAvailable(revision, latest), false)
  assert.equal(updateAvailable('b'.repeat(40), latest), true)
  assert.equal(updateAvailable(null, latest), true)
  await assert.rejects(latestRevision(async () => new Response('invalid')), /invalid source revision/)
  await assert.rejects(latestRevision(async () => new Response('', { status: 403 })), /HTTP 403/)
})

test('downloads only the matching platform installer at the checked commit', async () => {
  for (const [platform, name] of [['win32', 'install-gauge.ps1'], ['darwin', 'install-gauge.sh']]) {
    const result = await downloadInstaller(revision, platform, async (url, options) => {
      assert.equal(url, `https://raw.githubusercontent.com/MarquisC/Gauge/${revision}/${name}`)
      assert.equal(options.redirect, 'error')
      return new Response('installer')
    })
    assert.deepEqual(result, { name, contents: 'installer' })
  }
  await assert.rejects(downloadInstaller('../main', 'win32'), /Invalid Gauge source revision/)
  await assert.rejects(downloadInstaller(revision, 'linux'), /support Windows and macOS/)
})
