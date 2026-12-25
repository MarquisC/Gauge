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
