const catalog = [
  { name: 'Keychron K3', aliases: ['Keychron K3', 'Keychron K3 V2'], sprite: 0, mainsPowered: false },
  { name: 'Anticater VK-01', aliases: ['ANTICATER_MINI', 'ANTICATER_MIN', 'ANTICATER VK-01'], sprite: 1, mainsPowered: false },
  { name: 'SoundSticks Wireless', aliases: ['SoundSticks Wireless', 'Harman Kardon SoundSticks Wireless'], sprite: 2, mainsPowered: true },
  { name: 'Beats Pill', aliases: ['Beats Pill'], sprite: 3, mainsPowered: false },
  { name: 'Redragon M913', aliases: ['Redragon M913', 'Redragon M913 Impact Elite', 'Redragon M913 Gaming Mouse'], sprite: 4, mainsPowered: false },
  { name: 'Nothing Headphone (1)', aliases: ['Nothing Headphone (1)', 'Headphone (1)'], sprite: 5, mainsPowered: false },
]

const normalized = name => String(name ?? '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
export function artworkFor(name) {
  return catalog.find(item => item.aliases.some(alias => normalized(alias) === normalized(name))) ?? { name, sprite: -1, mainsPowered: false }
}
