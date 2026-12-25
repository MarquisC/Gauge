export const publicRepository = 'https://github.com/MarquisC/Gauge'

export function normalizeRepository(value) {
  const match = String(value ?? '').trim().match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i)
  return match ? `https://github.com/${match[1]}` : null
}

export function spriteDraft(name, repository = publicRepository) {
  const title = `Sprite request: ${name}`
  const body = `Please add a product sprite and device-name alias for this Bluetooth device.\n\nBluetooth display name: ${name}\n\nProduct model / reference image (optional):\n`
  const repo = normalizeRepository(repository)
  return { text: `${title}\n\n${body}`, url: repo ? `${repo}/issues/new?template=sprite-request.md&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}` : null }
}

export function canRequestReceiverSupport(receiver) {
  return receiver?.status === 'Battery Not Reported' && typeof receiver.name === 'string' && receiver.name.trim().length > 0 && typeof receiver.id === 'string' && /^[0-9a-f]{4}:[0-9a-f]{4}$/i.test(receiver.id)
}

export function receiverSupportDraft(receiver, repository = publicRepository) {
  if (!canRequestReceiverSupport(receiver)) return null
  const name = receiver.name.trim(), id = receiver.id.toUpperCase()
  const [vendor, product] = id.split(':')
  const title = `USB receiver support: ${name} (${id})`
  const body = `Please add battery reporting support for this USB wireless receiver.\n\nReceiver name: ${name}\nUSB VID: ${vendor}\nUSB PID: ${product}\nOperating system: Windows\n\nConnected accessory brand/model (if known):\n\nProduct reference or vendor software (optional):\n`
  const repo = normalizeRepository(repository)
  return { text: `${title}\n\n${body}`, url: repo ? `${repo}/issues/new?template=usb-receiver-request.md&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}` : null }
}
