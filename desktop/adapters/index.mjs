export async function loadAdapter(platform = process.platform) {
  if (platform === 'win32') return import('./windows.mjs')
  if (platform === 'darwin') return import('./macos.mjs')
  throw new Error(`Gauge has no Bluetooth adapter for ${platform}.`)
}
