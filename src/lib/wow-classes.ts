/** Chinese class names and class colors, keyed by class token. */
export const wowClasses: Record<string, { name: string; color: string; lightColor: string }> = {
  WARRIOR: { name: '战士', color: '#C69B6D', lightColor: '#805326' },
  PALADIN: { name: '圣骑士', color: '#F48CBA', lightColor: '#AD356A' },
  HUNTER: { name: '猎人', color: '#AAD372', lightColor: '#4A6B1F' },
  ROGUE: { name: '潜行者', color: '#FFF468', lightColor: '#796700' },
  PRIEST: { name: '牧师', color: '#FFFFFF', lightColor: 'var(--ui-text-highlighted)' },
  DEATHKNIGHT: { name: '死亡骑士', color: '#C41E3A', lightColor: '#A6142D' },
  SHAMAN: { name: '萨满祭司', color: '#0070DD', lightColor: '#005DB9' },
  MAGE: { name: '法师', color: '#3FC7EB', lightColor: '#006F88' },
  WARLOCK: { name: '术士', color: '#8788EE', lightColor: '#5351AF' },
  MONK: { name: '武僧', color: '#00FF98', lightColor: '#007451' },
  DRUID: { name: '德鲁伊', color: '#FF7C0A', lightColor: '#A94A00' },
  DEMONHUNTER: { name: '恶魔猎手', color: '#A330C9', lightColor: '#8B20AB' },
  EVOKER: { name: '唤魔师', color: '#33937F', lightColor: '#187462' },
}

export function classFileFromColor(rgb: string | undefined): string | undefined {
  if (!rgb) return undefined
  const color = rgb.toUpperCase()
  // The addon also uses white for a manually entered buyer with no known class.
  if (color === 'FFFFFF') return undefined
  return Object.keys(wowClasses).find((key) => wowClasses[key].color === `#${color}`)
}
