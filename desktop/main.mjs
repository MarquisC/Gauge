import { app, BrowserWindow, Tray, Menu, ipcMain, screen, shell, clipboard, nativeImage, dialog } from 'electron'
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { loadAdapter } from './adapters/index.mjs'
import { initialState, mergeScan, moveCard, gridSize } from './model.mjs'
import { artworkFor } from './catalog.mjs'
import { normalizeRepository, publicRepository, spriteDraft, canRequestReceiverSupport, receiverSupportDraft } from './sprite-request.mjs'
import { latestRevision, updateAvailable, startUpdate } from './updates.mjs'

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..')
app.setName('Gauge')
const dataDir = process.env.GAUGE_DESKTOP_DATA_DIR || join(app.getPath('appData'), 'Transductive', 'GaugeDesktop')
mkdirSync(dataDir, { recursive: true })
app.setPath('userData', dataDir)
const stateFile = join(dataDir, 'state.json')
let state
try { state = initialState(JSON.parse(readFileSync(stateFile, 'utf8'))) } catch { state = initialState() }
let window, tray, adapter, refreshTimer, scanning = false, busyKey = null, popupOpen = false, warning = ''
let updateStatus = ''
let usbReceivers = process.platform === 'win32' ? [] : null
const publicId = key => createHash('sha256').update(key).digest('hex').slice(0, 32)
const byId = id => state.devices.find(device => publicId(device.key) === id)
let repository = normalizeRepository(process.env.GAUGE_REPOSITORY_URL)
if (!repository) {
  try { repository = normalizeRepository(JSON.parse(readFileSync(join(root, 'repository.json'), 'utf8')).url) } catch {}
}
repository ??= publicRepository

function save() {
  try {
    writeFileSync(`${stateFile}.tmp`, JSON.stringify(state))
    renameSync(`${stateFile}.tmp`, stateFile)
  } catch (error) { console.warn('Gauge preferences could not be saved:', error.message) }
}

function layout() {
  const reference = state.position ?? screen.getCursorScreenPoint()
  const area = screen.getDisplayNearestPoint(reference).workArea
  const columns = Math.max(1, Math.min(state.columns, Math.floor((area.width - 22 + 20) / 204)))
  return { area, columns, ...gridSize(state.devices.length, columns) }
}

function fit() {
  if (!window || window.isDestroyed() || popupOpen) return
  const { area, width, height } = layout()
  const desired = state.position ?? { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2) }
  const x = Math.max(area.x, Math.min(desired.x, area.x + area.width - width))
  const y = Math.max(area.y, Math.min(desired.y, area.y + area.height - height))
  state.position = { x, y }
  window.setBounds({ x, y, width, height }, false)
  if (state.devices.length) { if (!window.isVisible()) window.showInactive() }
  else window.hide()
}

function publicState() {
  const { columns, width, height } = layout()
  return { columns, preferredColumns: state.columns, width, height, target: state.target, scanning, busyId: busyKey ? publicId(busyKey) : null, warning, updateStatus, usbReceivers,
    devices: state.devices.map(device => ({ id: publicId(device.key), name: device.name, level: device.level, connected: device.connected,
      refreshedAt: device.refreshedAt, lastSeenAt: device.lastSeenAt })) }
}

function publish() {
  if (window && !window.isDestroyed()) window.webContents.send('gauge:state', publicState())
  if (tray) tray.setToolTip(`Gauge · ${state.devices.filter(d => d.connected).length} connected · ${state.devices.filter(d => !d.connected).length} offline`)
}

async function refresh(id = null) {
  if (scanning || !adapter) return
  const target = id ? byId(id)?.key : null
  if (id && !target) return
  scanning = true; busyKey = target; publish()
  try {
    const snapshot = await adapter.scan({ target, previous: state.devices })
    if (Array.isArray(snapshot.usbReceivers)) usbReceivers = snapshot.usbReceivers
    state = mergeScan(state, snapshot, target)
    warning = snapshot.warnings?.join(' ') ?? ''
  } catch (error) {
    warning = `Bluetooth unavailable: ${error.message}`
    state = mergeScan(state, { devices: [] }, target)
  } finally {
    scanning = false; busyKey = null; fit(); save(); publish()
  }
}

async function checkForUpdates() {
  if (updateStatus) return
  updateStatus = 'Checking for Updates…'; publish()
  const message = (type, text, detail = '') => dialog.showMessageBox({ type, message: text, detail, buttons: ['OK'] })
  let installing = false
  try {
    if (!app.isPackaged) { await message('info', 'Gauge is running from a source checkout.'); return }
    const record = JSON.parse(readFileSync(join(root, 'gauge-install.json'), 'utf8'))
    if (record.product !== 'com.transductive.gauge.desktop') throw new Error('Unrecognized Gauge installation.')
    const revision = await latestRevision()
    if (!updateAvailable(record.revision, revision)) { await message('info', 'Gauge Is Up to Date'); return }
    const { response } = await dialog.showMessageBox({ type: 'info', message: 'A Gauge Update Is Available',
      detail: 'Install the latest source from GitHub. Gauge will restart automatically and retain your preferences.',
      buttons: ['Install Update', 'Later'], defaultId: 0, cancelId: 1 })
    if (response !== 0) return
    updateStatus = 'Installing Update…'; publish()
    const { child, logPath } = await startUpdate(revision, { dataDir, executable: process.execPath, registered: record.registered !== false })
    installing = true
    const failed = async error => {
      updateStatus = ''; publish()
      await message('error', 'Gauge Update Failed', `${error}\n\nLog: ${logPath}`)
    }
    child.once('error', error => failed(error.message))
    child.once('exit', code => { if (code !== 0) failed(`Installer exited with code ${code}.`); else { updateStatus = ''; publish() } })
  } catch (error) { await message('error', 'Could Not Check for Updates', error.message) }
  finally { if (!installing) { updateStatus = ''; publish() } }
}

async function requestReceiverSupport(id, name) {
  const receiver = usbReceivers?.find(item => item.id === id && item.name === name && canRequestReceiverSupport(item))
  const draft = receiverSupportDraft(receiver, repository)
  if (!draft) return
  if (draft.url) {
    try { await shell.openExternal(draft.url); return }
    catch (error) { console.warn('Could not open the USB receiver request:', error.message) }
  }
  const { response } = await dialog.showMessageBox({ type: 'info', message: 'Could Not Open Repository',
    detail: 'Copy the USB receiver support request to submit it manually.', buttons: ['Copy Request', 'Close'], cancelId: 1 })
  if (response === 0) clipboard.writeText(draft.text)
}

async function showUsbReceivers() {
  const requests = usbReceivers.filter(canRequestReceiverSupport)
  const { response } = await dialog.showMessageBox({ type: 'info', message: 'USB Receivers',
    detail: usbReceivers.length ? usbReceivers.map(r => `${r.name} (${r.id})\n${r.status}`).join('\n\n') : 'No USB receivers detected.',
    buttons: ['Close', ...requests.map(r => `+ ${r.name} (${r.id})`)], defaultId: 0, cancelId: 0 })
  if (response > 0) await requestReceiverSupport(requests[response - 1].id, requests[response - 1].name)
}

if (!app.requestSingleInstanceLock() || process.argv.includes('--gauge-quit')) app.quit()
else {
  app.on('second-instance', (event, argv) => {
    if (argv.includes('--gauge-quit')) { app.quit(); return }
    if (window && state.devices.length) { window.show(); window.focus() }
  })
  app.whenReady().then(async () => {
    if (process.platform === 'darwin') app.dock.hide()
    adapter = await loadAdapter()
    window = new BrowserWindow({ width: 620, height: 196, show: false, frame: false, transparent: true, skipTaskbar: true,
      hasShadow: false, resizable: false, fullscreenable: false, backgroundColor: '#00000000', acceptFirstMouse: true,
      webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', event => event.preventDefault())
    window.on('blur', () => { if (popupOpen) window.webContents.send('gauge:dismiss') })
    window.on('closed', () => { window = null })
    const iconPath = join(root, 'art', 'GaugeIcon.png')
    const icon = nativeImage.createFromPath(iconPath).resize({ width: 20, height: 20 })
    tray = new Tray(icon)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Refresh All', click: () => refresh() },
      { label: 'Check for Updates', click: checkForUpdates },
      ...(process.platform === 'win32' ? [{ label: 'USB Receivers', click: showUsbReceivers }] : []),
      { label: 'Show Gauge', click: () => { fit(); if (state.devices.length) window.focus() } },
      { type: 'separator' }, { label: 'Close Gauge', click: () => app.quit() },
    ]))
    tray.on('double-click', () => { fit(); if (state.devices.length) window.focus() })
    await window.loadFile(join(here, 'renderer', 'index.html'))
    fit(); publish(); await refresh()
    refreshTimer = setInterval(() => refresh(), 30000)
    screen.on('display-metrics-changed', () => { fit(); publish() })
  }).catch(error => { console.error(error); app.quit() })
}

function fromWindow(event) { return window && !window.isDestroyed() && event.sender === window.webContents }
ipcMain.handle('gauge:get', event => fromWindow(event) ? publicState() : null)
ipcMain.handle('gauge:refresh', (event, id) => { if (fromWindow(event)) return refresh(typeof id === 'string' ? id : null) })
ipcMain.handle('gauge:check-updates', event => { if (fromWindow(event)) return checkForUpdates() })
ipcMain.handle('gauge:reorder', (event, from, to) => {
  if (!fromWindow(event)) return
  const a = byId(from), b = byId(to)
  if (a && b) { state = moveCard(state, a.key, b.key); save(); publish() }
})
ipcMain.handle('gauge:settings', (event, settings) => {
  if (!fromWindow(event)) return
  if ([3, 4, 5].includes(settings?.columns)) state.columns = settings.columns
  if ([15, 30, 60, 180, 360].includes(settings?.target)) state.target = settings.target
  popupOpen = false; fit(); save(); publish()
})
ipcMain.on('gauge:move', (event, dx, dy) => {
  if (!fromWindow(event) || !Number.isFinite(dx) || !Number.isFinite(dy)) return
  const [x, y] = window.getPosition()
  state.position = { x: Math.round(x + dx), y: Math.round(y + dy) }
  window.setPosition(state.position.x, state.position.y, false)
})
ipcMain.on('gauge:move-end', event => { if (fromWindow(event)) { fit(); save(); publish() } })
ipcMain.on('gauge:interactive', (event, interactive) => {
  // On macOS the transparent window can stop receiving the mousemove needed
  // to leave click-through mode. Keep native mouse input enabled there.
  if (fromWindow(event)) window.setIgnoreMouseEvents(process.platform === 'darwin' ? false : !interactive, { forward: true })
})
ipcMain.on('gauge:popup', (event, size) => {
  if (!fromWindow(event)) return
  if (!size) { popupOpen = false; fit(); return }
  const base = layout()
  const width = Math.min(base.area.width, Math.max(base.width, Math.ceil(Number(size.width) || 0)))
  const height = Math.min(base.area.height, Math.max(base.height, Math.ceil(Number(size.height) || 0)))
  popupOpen = true
  window.setSize(width, height, false)
})
ipcMain.handle('gauge:sprite', async (event, id) => {
  if (!fromWindow(event)) return null
  const device = byId(id)
  if (!device || artworkFor(device.name).sprite >= 0) return null
  const draft = spriteDraft(device.name, repository)
  if (draft.url) {
    try { await shell.openExternal(draft.url); return { opened: true } }
    catch (error) { console.warn('Could not open the sprite request:', error.message) }
  }
  return { opened: false }
})
ipcMain.handle('gauge:copy', (event, id) => {
  if (!fromWindow(event)) return
  const device = byId(id)
  if (device && artworkFor(device.name).sprite < 0) clipboard.writeText(spriteDraft(device.name, repository).text)
})
ipcMain.handle('gauge:receiver-support', (event, id, name) => {
  if (fromWindow(event)) return requestReceiverSupport(id, name)
})
ipcMain.on('gauge:close', event => { if (fromWindow(event)) app.quit() })
app.on('before-quit', () => { clearInterval(refreshTimer); save(); tray?.destroy() })
app.on('window-all-closed', () => app.quit())
process.on('SIGTERM', () => app.quit())
