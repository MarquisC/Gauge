import { artworkFor } from './catalog.mjs'

export const GRACE_MS = 24 * 60 * 60 * 1000
export const DEFAULT_TARGET = 60
const date = value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : null

export function initialState(saved = {}, now = Date.now()) {
  return {
    devices: (Array.isArray(saved.devices) ? saved.devices : []).filter(d => d.key && d.name && date(d.lastSeenAt) !== null && now - date(d.lastSeenAt) < GRACE_MS)
      .map(d => ({ ...d, connected: false })),
    order: Array.isArray(saved.order) ? saved.order.filter(key => typeof key === 'string') : [],
    columns: [3, 4, 5].includes(saved.columns) ? saved.columns : 5,
    target: [15, 30, 60, 180, 360].includes(saved.target) ? saved.target : DEFAULT_TARGET,
    position: saved.position && Number.isFinite(saved.position.x) && Number.isFinite(saved.position.y) ? saved.position : null,
  }
}

export function mergeScan(state, snapshot, target = null, now = Date.now()) {
  const iso = new Date(now).toISOString()
  const previous = new Map(state.devices.map(d => [d.key, d]))
  const seen = new Map()
  for (const record of snapshot.devices ?? []) {
    if (!record.key || !record.name) continue
    const old = previous.get(record.key)
    const retain = target !== null && record.key !== target && old?.connected
    const value = retain ? old.level : record.level
    seen.set(record.key, { key: record.key, name: record.name, connected: true, lastSeenAt: iso,
      level: Number.isInteger(value) && value >= 0 && value <= 100 ? value : null,
      source: retain ? old.source : record.source,
      refreshedAt: retain ? old.refreshedAt : record.refreshedAt ?? iso })
  }
  for (const old of state.devices) {
    if (!seen.has(old.key) && date(old.lastSeenAt) !== null && now - date(old.lastSeenAt) < GRACE_MS) {
      seen.set(old.key, { ...old, connected: false })
    }
  }
  const alphabetical = [...seen.values()].sort((a, b) => artworkFor(a.name).name.localeCompare(artworkFor(b.name).name))
  const order = [...new Set([...state.order, ...alphabetical.map(d => d.key)])]
  return { ...state, order, devices: alphabetical.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)) }
}

export function moveCard(state, fromKey, toKey) {
  const cards = [...state.devices]
  const from = cards.findIndex(d => d.key === fromKey), to = cards.findIndex(d => d.key === toKey)
  if (from < 0 || to < 0 || from === to) return state
  cards.splice(to, 0, cards.splice(from, 1)[0])
  const active = new Set(cards.map(d => d.key))
  let next = 0
  const order = state.order.map(key => active.has(key) ? cards[next++].key : key)
  return { ...state, devices: cards, order }
}

export function freshness(device, target = DEFAULT_TARGET, now = Date.now()) {
  const stamp = date(device.refreshedAt)
  if (stamp === null) return { text: 'Waiting for Refresh', status: 'fresh' }
  const seconds = Math.max(0, Math.floor((now - stamp) / 1000))
  const [amount, unit] = seconds >= 3600 ? [Math.floor(seconds / 3600), 'Hour'] : seconds >= 60 ? [Math.floor(seconds / 60), 'Minute'] : [seconds, 'Second']
  const age = now - stamp, targetMs = target * 60000
  return { text: `Refreshed ${amount} ${unit}${amount === 1 ? '' : 's'} Ago`, status: age >= targetMs ? 'overdue' : age >= .75 * targetMs ? 'warning' : 'fresh' }
}

export function batteryText(device) {
  return device.level != null ? `${device.level}%` : artworkFor(device.name).mainsPowered ? 'AC Powered' : 'Not Reported'
}

export function gridSize(count, columns, width = 184) {
  const rows = Math.ceil(count / columns)
  return { width: Math.max(1, Math.min(count, columns) * width + (Math.min(count, columns) - 1) * 20 + 22),
    height: Math.max(1, rows * 174 + (rows - 1) * 20 + 22) }
}
