import { artworkFor } from '../catalog.mjs'
import { freshness, batteryText } from '../model.mjs'
import { canRequestReceiverSupport } from '../sprite-request.mjs'

const api = window.gauge
const grid = document.querySelector('#grid'), menu = document.querySelector('#menu')
const icons = {
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 5.5M20 5v6h-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 3v18M3 12h18"/></svg>',
  plug: '<svg class="plug" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M7 2v5m6-5v5M5 7v2a5 5 0 0 0 10 0V7m-5 7v4"/></svg>',
}
let state = { devices: [], columns: 5, target: 60 }, drag = null, activeMenu = null, lastInteractive = null
const atlas = new Image()
let atlasBounds = []
atlas.src = new URL('../../art/DeviceSprites.png', import.meta.url).href
const ready = new Promise((resolve, reject) => { atlas.onload = resolve; atlas.onerror = reject })
async function prepareAtlas() {
  await ready
  const surface = document.createElement('canvas'); surface.width = atlas.width; surface.height = atlas.height
  const ctx = surface.getContext('2d', { willReadFrequently: true }); ctx.drawImage(atlas, 0, 0)
  const pixels = ctx.getImageData(0, 0, atlas.width, atlas.height).data
  const columns = Math.floor(atlas.width / atlas.height)
  atlasBounds = Array.from({ length: columns }, (_, index) => {
    const start = index * atlas.height, end = (index + 1) * atlas.height
    let left = end, right = start, top = atlas.height, bottom = 0
    for (let y = 0; y < atlas.height; y += 3) for (let x = start; x < end; x += 3) if (pixels[(y * atlas.width + x) * 4 + 3] >= 45) {
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
    if (right <= left || bottom <= top) return [start, 0, end - start, atlas.height]
    left = Math.max(start, left - 8); right = Math.min(end, right + 8); top = Math.max(0, top - 8); bottom = Math.min(atlas.height, bottom + 8)
    return [left, top, right - left, bottom - top]
  })
  render()
}
prepareAtlas().catch(console.error)

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text != null) node.textContent = text
  return node
}
function sprite(canvas, index) {
  if (!atlasBounds.length) return
  const dpr = window.devicePixelRatio || 1, width = 144 * dpr, height = 78 * dpr
  canvas.width = Math.round(width); canvas.height = Math.round(height)
  const [x, y, w, h] = atlasBounds[index], scale = Math.min(width / w, height / h)
  const context = canvas.getContext('2d'); context.imageSmoothingQuality = 'high'
  context.drawImage(atlas, x, y, w, h, (width - w * scale) / 2, (height - h * scale) / 2, w * scale, h * scale)
}
function isBusy(device) { return state.scanning && (!state.busyId || state.busyId === device.id) }
function updateFreshness() {
  for (const card of grid.querySelectorAll('.card')) {
    const device = state.devices.find(d => d.id === card.dataset.id)
    if (!device) continue
    const age = freshness(device, state.target), busy = isBusy(device)
    card.querySelector('.timestamp').textContent = busy ? 'Refreshing…' : age.text
    const refresh = card.querySelector('.refresh')
    refresh.className = `refresh ${busy ? 'busy' : age.status}`
    refresh.disabled = state.scanning
  }
}
function makeCard(device) {
  const artwork = artworkFor(device.name)
  const card = element('article', 'card'); card.dataset.id = device.id
  const art = element('div', 'art')
  if (artwork.sprite >= 0) { const canvas = element('canvas'); sprite(canvas, artwork.sprite); art.append(canvas) }
  else {
    const add = element('button', 'sprite-add'); add.innerHTML = icons.plus; add.title = 'Request device artwork'; add.setAttribute('aria-label', `Request artwork for ${device.name}`)
    add.addEventListener('click', async event => { event.stopPropagation(); const result = await api.sprite(device.id); if (result && !result.opened) openSpriteMenu(event, device.id) })
    art.append(add)
  }
  card.append(art)
  if (!device.connected) card.append(element('span', 'offline', 'Offline'))
  const name = element('div', 'name'), label = element('span', null, artwork.name); name.append(label); name.title = device.name; card.append(name)
  const line = element('div', 'battery-line')
  if (device.level == null && artwork.mainsPowered) { line.classList.add('ac'); line.innerHTML = icons.plug }
  else {
    if (device.level == null) line.classList.add('unknown')
    const battery = element('span', `battery${device.level == null ? ' unknown' : device.level <= 20 ? ' low' : ''}`), fill = element('div', 'battery-fill')
    if (device.level != null) fill.style.width = `${device.level}%`
    battery.append(fill); line.append(battery)
  }
  line.append(element('span', null, batteryText(device))); card.append(line)
  card.append(element('div', 'timestamp'))
  const refresh = element('button', 'refresh'); refresh.innerHTML = icons.refresh; refresh.title = 'Refresh this device'; refresh.setAttribute('aria-label', `Refresh ${device.name}`)
  refresh.addEventListener('click', event => { event.stopPropagation(); api.refresh(device.id) }); card.append(refresh)
  card.addEventListener('pointerdown', event => beginDrag(event, card))
  return card
}
function render() {
  if (drag) return
  grid.replaceChildren()
  for (let index = 0; index < state.devices.length; index += state.columns) {
    const row = element('div', 'row')
    state.devices.slice(index, index + state.columns).forEach(device => row.append(makeCard(device)))
    grid.append(row)
  }
  updateFreshness()
}

function beginDrag(event, card) {
  if (event.button !== 0 || event.target.closest('button') || state.scanning || activeMenu) return
  drag = { card, id: card.dataset.id, startX: event.screenX, startY: event.screenY, lastX: event.screenX, lastY: event.screenY, group: event.shiftKey || state.devices.length === 1, moved: false, target: card.dataset.id }
  card.setPointerCapture(event.pointerId)
  card.addEventListener('pointermove', moveDrag)
  card.addEventListener('pointerup', endDrag, { once: true })
  card.addEventListener('pointercancel', cancelDrag, { once: true })
}
function moveDrag(event) {
  if (!drag) return
  const dx = event.screenX - drag.startX, dy = event.screenY - drag.startY
  if (!drag.moved && Math.hypot(dx, dy) < 4) return
  drag.moved = true
  if (drag.group) {
    api.move(event.screenX - drag.lastX, event.screenY - drag.lastY)
    drag.lastX = event.screenX; drag.lastY = event.screenY
  } else {
    drag.card.classList.add('dragged'); drag.card.style.transform = `translate3d(${dx}px,${dy}px,0)`
    let best = Infinity
    for (const other of grid.querySelectorAll('.card')) {
      const rect = other.getBoundingClientRect()
      const centerX = (rect.left + rect.right) / 2 - (other === drag.card ? dx : 0)
      const centerY = (rect.top + rect.bottom) / 2 - (other === drag.card ? dy : 0)
      const distance = Math.hypot(event.clientX - centerX, event.clientY - centerY)
      if (distance < best) { best = distance; drag.target = other.dataset.id }
      other.classList.remove('drop-target')
    }
    const target = [...grid.querySelectorAll('.card')].find(card => card.dataset.id === drag.target)
    if (target !== drag.card) target?.classList.add('drop-target')
  }
}
function releaseDrag() {
  const finished = drag; drag = null
  finished.card.removeEventListener('pointermove', moveDrag)
  finished.card.removeEventListener('pointerup', endDrag)
  finished.card.removeEventListener('pointercancel', cancelDrag)
  render(); return finished
}
function endDrag() { if (!drag) return; const finished = releaseDrag(); if (!finished.moved) return; if (finished.group) api.moveEnd(); else api.reorder(finished.id, finished.target) }
function cancelDrag() { if (drag) releaseDrag() }

function menuItem(text, action, options = {}) {
  const button = element('button', `menu-item${options.close ? ' close' : ''}${options.hint ? ' hint' : ''}`, text)
  button.type = 'button'; button.setAttribute('role', 'menuitem')
  if (options.arrow || options.checked) button.append(element('span', options.checked ? 'check' : null, options.checked ? '✓' : '›'))
  if (options.hint) button.disabled = true
  else button.addEventListener('click', action)
  menu.append(button)
}
function placeMenu(x, y) {
  menu.hidden = false
  x = Math.max(0, Math.min(x, state.width - menu.offsetWidth - 5))
  y = Math.max(0, Math.min(y, state.height - menu.offsetHeight - 5))
  menu.style.left = `${x}px`; menu.style.top = `${y}px`
  activeMenu = { x, y }; api.popup({ width: x + menu.offsetWidth + 5, height: y + menu.offsetHeight + 5 })
}
function closeMenu() { if (activeMenu) { activeMenu = null; menu.hidden = true; api.popup(null) } }
function changeSetting(options) { closeMenu(); api.settings(options) }
function openMenu(event) {
  event.preventDefault(); if (drag) return
  menu.replaceChildren()
  menuItem('Refresh All', () => { closeMenu(); api.refresh(null) })
  menuItem('Layout', () => openSubmenu('layout'), { arrow: true })
  menuItem('Refresh Target', () => openSubmenu('target'), { arrow: true })
  menuItem('Help', () => openSubmenu('help'), { arrow: true })
  menuItem(state.updateStatus || 'Check for Updates', () => { closeMenu(); api.checkUpdates() }, { hint: Boolean(state.updateStatus) })
  menu.append(element('div', 'menu-divider'))
  menuItem('Close Gauge', () => api.close(), { close: true })
  placeMenu(event.clientX, event.clientY)
}
function openSubmenu(type) {
  const { x, y } = activeMenu
  menu.replaceChildren(); menuItem('‹ Back', () => openMenu({ preventDefault() {}, clientX: x, clientY: y }))
  if (type === 'layout') for (const columns of [3, 4, 5]) menuItem(`${columns} Cards`, () => changeSetting({ columns }), { checked: columns === state.preferredColumns })
  if (type === 'target') for (const target of [15, 30, 60, 180, 360]) menuItem(target < 60 ? `${target} Minutes` : `${target / 60} Hour${target === 60 ? '' : 's'}`, () => changeSetting({ target }), { checked: target === state.target })
  if (type === 'help') {
    for (const note of [state.devices.length === 1 ? 'Drag to Move Gauge' : 'Drag to Reorder Cards', 'Shift-Drag to Move the Whole Grid', 'Click + to Request Artwork']) menuItem(note, null, { hint: true })
    if (Array.isArray(state.usbReceivers)) menuItem('USB Receivers', () => openSubmenu('usb'), { arrow: true })
  }
  if (type === 'usb') {
    if (!state.usbReceivers.length) menuItem('No USB Receivers Detected', null, { hint: true })
    for (const receiver of state.usbReceivers) {
      const row = element('div', 'receiver-row')
      const details = element('div', 'receiver-details')
      details.append(element('span', 'receiver-name', receiver.name), element('span', 'receiver-status', `${receiver.id} · ${receiver.status}`))
      row.append(details)
      if (canRequestReceiverSupport(receiver)) {
        const add = element('button', 'receiver-add')
        add.type = 'button'; add.setAttribute('role', 'menuitem'); add.title = 'Request USB receiver support'
        add.setAttribute('aria-label', `Request support for ${receiver.name} (${receiver.id})`)
        add.innerHTML = icons.plus
        add.addEventListener('click', () => { closeMenu(); api.receiverSupport(receiver.id, receiver.name) })
        row.append(add)
      }
      menu.append(row)
    }
  }
  placeMenu(x, y)
}
function openSpriteMenu(event, id) { menu.replaceChildren(); menuItem('Copy Sprite Request', () => { api.copy(id); closeMenu() }); menuItem('Could Not Open Repository', null, { hint: true }); placeMenu(event.clientX, event.clientY) }
document.addEventListener('contextmenu', openMenu)
document.addEventListener('pointerdown', event => { if (activeMenu && !menu.contains(event.target)) closeMenu() })
document.addEventListener('keydown', event => { if (event.key === 'Escape') { if (activeMenu) closeMenu(); else api.close() } if (event.key === 'F5') { event.preventDefault(); api.refresh(null) } })
function changeInteraction(value) { if (lastInteractive !== value) { lastInteractive = value; api.interactive(value) } }
document.addEventListener('mousemove', event => changeInteraction(Boolean(drag || event.target.closest('.card, .glass-menu'))))
document.addEventListener('mouseleave', () => { if (!drag && !activeMenu) changeInteraction(false) })
api.onDismiss(closeMenu)
api.subscribe(next => { state = next; if (!drag) render(); else updateFreshness() })
state = await api.get(); render(); setInterval(updateFreshness, 1000)
