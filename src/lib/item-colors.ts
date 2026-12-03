export const itemToneColors = {
  accent: '#ffd100',
  effect: '#1eff00',
  muted: '#9d9d9d',
}

const qualities = [
  '#9d9d9d',
  '#ffffff',
  '#1eff00',
  '#0070dd',
  '#a335ee',
  '#ff8000',
  '#e6cc80',
  '#00ccff',
]
const lightQualities = [
  '#666666',
  'var(--ui-text-highlighted)',
  '#167300',
  '#005db9',
  '#8e00b5',
  '#a64c00',
  '#795d1e',
  '#006d85',
]

export function itemQualityColor(quality: number | undefined): string {
  return qualities[quality ?? 1] ?? qualities[1]
}

export function lightItemQualityColor(quality: number | undefined): string {
  return lightQualities[quality ?? 1] ?? lightQualities[1]
}

export function itemLinkQuality(link: string): number | undefined {
  const current = /\|cnIQ(\d+):\|Hitem:/i.exec(link)
  if (current) return Number(current[1])
  const legacy = /\|c[\da-f]{2}([\da-f]{6})\|Hitem:/i.exec(link)
  if (!legacy) return undefined
  const quality = qualities.indexOf(`#${legacy[1].toLowerCase()}`)
  return quality >= 0 ? quality : undefined
}
