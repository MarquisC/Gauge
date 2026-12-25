// Run with Electron on macOS; uses disposable preferences and synthetic input.
import assert from 'node:assert/strict'
import { app, BrowserWindow } from 'electron'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'darwin') throw new Error('Run this interaction check on macOS.')
const dataDir = mkdtempSync(join(tmpdir(), 'gauge-interaction-'))
process.env.GAUGE_DESKTOP_DATA_DIR = dataDir
writeFileSync(join(dataDir, 'state.json'), JSON.stringify({ position: { x: 100, y: 100 },
  devices: [{ key: 'test', name: 'Beats Pill', level: 75, lastSeenAt: new Date().toISOString() }] }))
const mouseModes = []
const setIgnoreMouseEvents = BrowserWindow.prototype.setIgnoreMouseEvents
BrowserWindow.prototype.setIgnoreMouseEvents = function (ignore, options) {
  mouseModes.push(ignore)
  return setIgnoreMouseEvents.call(this, ignore, options)
}
const timeout = setTimeout(() => { console.error('Interaction check timed out.'); app.exit(1) }, 45000)
app.on('quit', () => { clearTimeout(timeout); rmSync(dataDir, { recursive: true, force: true }) })

async function run() {
  try {
    await import('../main.mjs')
    await app.whenReady()
    let win, ready = false
    for (let attempt = 0; attempt < 400; attempt++) {
      win = BrowserWindow.getAllWindows()[0]
      if (win && !win.webContents.isLoading()) {
        ready = await win.webContents.executeJavaScript('Boolean(window.gauge && document.querySelector(".card")) && window.gauge.get().then(state => !state.scanning)')
        if (ready) break
      }
      await delay(50)
    }
    assert.ok(ready, 'Gauge rendered cards and completed its initial scan')
    win.show()
    win.focus()
    await delay(150)
    for (let attempt = 0; attempt < 3; attempt++) {
      await win.webContents.executeJavaScript(`
        document.dispatchEvent(new MouseEvent('mouseleave'));
        window.gauge.get();
      `)
      await win.webContents.executeJavaScript(`
        document.querySelector('.card').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
        window.gauge.get();
      `)
    }
    assert.ok(mouseModes.length >= 6, 'Mouse leave/re-entry reaches the main process')
    assert.equal(mouseModes.includes(true), false, 'Mac window never becomes click-through')

    const snapshot = await win.webContents.executeJavaScript('window.gauge.get()')
    win.webContents.send('gauge:state', { ...snapshot, devices: snapshot.devices.slice(0, 1) })
    await delay(100)
    for (const modifiers of [[], ['shift']]) {
      const before = win.getPosition()
      // Electron input reaches the renderer, pointer capture, and window-move IPC.
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 80, y: 110, globalX: before[0] + 80, globalY: before[1] + 110 })
      win.webContents.sendInputEvent({ type: 'mouseDown', x: 80, y: 110, globalX: before[0] + 80, globalY: before[1] + 110, button: 'left', clickCount: 1, modifiers })
      await delay(100)
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 110, y: 130, globalX: before[0] + 110, globalY: before[1] + 130, modifiers: [...modifiers, 'leftButtonDown'] })
      await delay(200)
      win.webContents.sendInputEvent({ type: 'mouseUp', x: 80, y: 110, globalX: before[0] + 110, globalY: before[1] + 130, button: 'left', clickCount: 1, modifiers })
      await delay(200)
      assert.deepEqual(win.getPosition(), [before[0] + 30, before[1] + 20], `${modifiers.length ? 'Shift-drag' : 'Ordinary drag'} moves a single card`)
    }
    console.log('PASS: Mac mouse re-entry stays interactive; ordinary drag and Shift-drag move a single card.')
    app.once('before-quit', () => console.log('PASS: installer quit request closes the running Electron instance.'))
    const quit = spawn(process.execPath, [fileURLToPath(new URL('../main.mjs', import.meta.url)), '--gauge-quit'], { env: process.env, stdio: 'ignore' })
    quit.on('error', error => { console.error(error); app.exit(1) })
    // The quit helper must not keep the instance it is closing alive.
    quit.unref()
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
}
run()
