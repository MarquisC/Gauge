import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialState, mergeScan, moveCard, freshness, batteryText, gridSize, GRACE_MS } from '../model.mjs'
import { artworkFor } from '../catalog.mjs'
import { normalizeRepository, spriteDraft, canRequestReceiverSupport, receiverSupportDraft } from '../sprite-request.mjs'
import { parseSystemProfiler } from '../adapters/macos.mjs'
import { loadAdapter } from '../adapters/index.mjs'

const now = Date.parse('2026-01-01T12:00:00Z')
const reading = (key, name, level, time = now) => ({ key, name, level, source: 'Windows', connected: true, refreshedAt: new Date(time).toISOString() })

test('shared skin maps familiar device aliases and missing artwork consistently', () => {
  assert.equal(artworkFor('ANTICATER_MINI').name, 'Anticater VK-01')
  assert.equal(artworkFor('ANTICATER VK01').sprite, 1)
  assert.equal(artworkFor('Beats Pill').sprite, 3)
  assert.equal(artworkFor('beats-pill').mainsPowered, false)
  assert.equal(artworkFor('Redragon M913 Impact Elite').sprite, 4)
  assert.equal(batteryText(reading('usb', 'Redragon M913', 90)), '90%')
  assert.equal(artworkFor('Unknown Bluetooth Speaker').sprite, -1)
  assert.equal(batteryText(reading('a', 'Beats Pill', 0)), '0%')
  assert.equal(batteryText(reading('b', 'SoundSticks Wireless', null)), 'AC Powered')
  assert.equal(batteryText(reading('c', 'Keychron K3', null)), 'Not Reported')
  assert.deepEqual(gridSize(4, 5), { width: 818, height: 196 })
})

test('relative ages and freshness colors use the shared target', () => {
  assert.deepEqual(freshness(reading('a', 'A', 50, now - 15000), 60, now), { text: 'Refreshed 15 Seconds Ago', status: 'fresh' })
  assert.equal(freshness(reading('a', 'A', 50, now - 45 * 60000), 60, now).status, 'warning')
  assert.equal(freshness(reading('a', 'A', 50, now - 3 * 3600000), 60, now).status, 'overdue')
})

test('one-day retention, reconnection, targeted refresh, and card ordering survive scans', () => {
  let state = mergeScan(initialState({}, now), { devices: [reading('a', 'A', 90), reading('b', 'B', 80)] }, null, now)
  state = moveCard(state, 'a', 'b')
  assert.deepEqual(state.devices.map(d => d.key), ['b', 'a'])
  state = mergeScan(state, { devices: [reading('a', 'A', 91, now + 1000), reading('b', 'B', 70, now + 1000)] }, 'a', now + 1000)
  assert.equal(state.devices[0].level, 80)
  assert.equal(state.devices[1].level, 91)
  state = mergeScan(state, { devices: [reading('b', 'B', 80, now + 2000)] }, null, now + 2000)
  assert.equal(state.devices[1].connected, false)
  assert.equal(state.devices[1].level, 91)
  assert.equal(initialState(state, now + 3000).devices.length, 2)
  state = mergeScan(state, { devices: [] }, null, now + GRACE_MS + 1001)
  assert.equal(state.devices.some(d => d.key === 'a'), false)
})

test('macOS adapter parses connected devices only and never invents a battery level', () => {
  const fixture = { SPBluetoothDataType: [{ controller_properties: { controller_state: 'attrib_on' }, device_connected: [
    { 'Magic Keyboard': { device_address: '01:02:03:04:05:06', device_batteryLevelMain: '83%' } },
    { 'SoundSticks Wireless': { device_address: '11:12:13:14:15:16' } },
    { 'Earbuds': { device_address: '21:22:23:24:25:26', device_batteryLevelLeft: '75%', device_batteryLevelRight: '60%' } },
  ], device_not_connected: [{ 'Sleeping device': { device_address: '31:32:33:34:35:36', device_batteryLevelMain: '95%' } }] }] }
  const result = parseSystemProfiler(fixture, new Date(now).toISOString())
  assert.equal(result.radio, 'On')
  assert.deepEqual(result.devices.map(d => d.level), [83, null, null])
  assert.equal(result.devices.some(d => d.name === 'Sleeping device'), false)
  assert.throws(() => parseSystemProfiler({}))
})

test('sprite requests use a validated repository and a user-reviewed draft', () => {
  assert.equal(normalizeRepository('git@github.com:example/gauge.git'), 'https://github.com/example/gauge')
  assert.equal(normalizeRepository('https://token@github.com/example/gauge'), null)
  assert.match(spriteDraft('Beats Pill & speaker', 'https://github.com/example/gauge').url, /Beats%20Pill%20%26%20speaker/)
  assert.match(spriteDraft('Beats Pill').url, /^https:\/\/github\.com\/MarquisC\/Gauge\/issues\/new\?template=sprite-request\.md&title=/)
  assert.equal(spriteDraft('Beats Pill', null).url, null)
})

test('adapter selection matches the host platform', async () => {
  assert.equal(typeof (await loadAdapter('win32')).scan, 'function')
  assert.equal(typeof (await loadAdapter('darwin')).scan, 'function')
  await assert.rejects(loadAdapter('linux'))
})

test('unsupported USB receivers draft a support issue containing only public product identifiers', () => {
  const receiver = { name: 'Keyboard & Headset Receiver', id: '046d:c548', status: 'Battery Not Reported', instance: 'private-instance-path' }
  assert.equal(canRequestReceiverSupport(receiver), true)
  const draft = receiverSupportDraft(receiver)
  const url = new URL(draft.url)
  assert.equal(url.origin + url.pathname, 'https://github.com/MarquisC/Gauge/issues/new')
  assert.equal(url.searchParams.get('template'), 'usb-receiver-request.md')
  assert.equal(url.searchParams.get('title'), 'USB receiver support: Keyboard & Headset Receiver (046D:C548)')
  assert.match(url.searchParams.get('body'), /USB VID: 046D\nUSB PID: C548/)
  assert.doesNotMatch(draft.text, /private-instance-path/)
  assert.equal(receiverSupportDraft({ ...receiver, status: 'Battery Supported' }), null)
  assert.equal(receiverSupportDraft({ ...receiver, status: 'Awaiting Battery Reading' }), null)
  assert.equal(receiverSupportDraft({ ...receiver, id: 'invalid' }), null)
})
