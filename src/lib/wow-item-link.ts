import { itemLinkQuality } from './item-colors'

/** The same item-link fields are used by inventory, equipment and raid bills. */
export function itemLinkFields(link: string | undefined) {
  const payload = link && /\|Hitem:([\d:-]+)/.exec(link)?.[1]
  const fields = payload ? payload.split(':') : []
  const id = Number(fields[0])
  const label = link && /\|h\[([^\]]+)\]\|h/.exec(link)?.[1]
  const gemSlots = fields.slice(2, 6).map(Number)
  while (gemSlots.length && !gemSlots[gemSlots.length - 1]) gemSlots.pop()
  return {
    id: Number.isSafeInteger(id) && id > 0 ? id : undefined,
    name: label?.replace(/\|A[^|]+\|a|\|T[^|]+\|t/g, '').trim() || undefined,
    quality: link ? itemLinkQuality(link) : undefined,
    link,
    enchant: Number(fields[1]) || undefined,
    gems: gemSlots.filter((gem) => gem > 0),
    gemSlots,
  }
}
