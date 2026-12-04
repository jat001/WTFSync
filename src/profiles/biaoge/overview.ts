import {
  asNumber,
  asString,
  asTable,
  hasTableData,
  tableEntries,
  valueOf,
  type LuaKeyValue,
  type LuaNode,
  type LuaTable,
} from '../../core/lua/ast'
import { equipmentSlots } from '../../lib/equipment-slots'
import { itemLinkFields } from '../../lib/wow-item-link'
import type { ForeverRuleset } from '../../lib/wow-realms'
import { availableCharacterData, type Character } from '../../core/profile'
import {
  currencyNames,
  difficultyNames,
  primaryProfessionNames,
  professionNames,
  raidNames,
  standings,
  taskNames,
  titanWorldBossNames,
  worldBossNames,
} from './overview-names'

interface CharacterSummary extends Character {
  realmId: number
}

interface RaidBoss {
  name: string
  killed: boolean
}

export interface RaidLock {
  key: string
  name: string
  difficulty?: string
  players?: number
  resetAt?: number
  progress?: string
  bosses: RaidBoss[]
}

interface Currency {
  id: number | string
  name: string
  count: number
  weekly?: string
  total?: string
}

interface Equipment {
  slot: number
  part: string
  name: string
  link?: string
  level?: number
  quality?: number
  iconTexture?: number
  storage?: { bags?: number; bank?: number; mail?: number }
}

interface Quest {
  key: string
  name: string
  resetAt?: number
  count?: number
  unfinished: boolean
}

interface ProfessionCooldown {
  key: string
  name: string
  resetAt?: number
  ready: boolean
}

export interface ProfessionSkill {
  key: number | string
  name: string
  progress?: string
}

interface Reputation {
  id: number
  name: string
  standing?: string
  progress?: string
}

export interface OverviewCharacter extends CharacterSummary {
  account: string
  /** BGNext's key for the client family in its character store. */
  family?: string
  ruleset?: ForeverRuleset
  gold?: number
  note?: string
  restedXp?: number
  /** Undefined if there is no saved raid status. A saved empty list stays empty. */
  raids?: RaidLock[]
  currencies: Currency[]
  equipment: Equipment[]
  quests: Quest[]
  professions: ProfessionCooldown[]
  primaryProfessions?: ProfessionSkill[]
  secondarySkills?: ProfessionSkill[]
  reputation: Reputation[]
}

export function numberField(node: LuaNode | undefined, key: LuaKeyValue): number | undefined {
  const value = asNumber(valueOf(node, key))
  return value !== undefined && Number.isFinite(value) ? value : undefined
}

function textField(node: LuaNode | undefined, key: LuaKeyValue): string | undefined {
  return asString(valueOf(node, key))
}

function flag(node: LuaNode | undefined, key: LuaKeyValue): boolean {
  const field = valueOf(node, key)
  return field?.kind === 'boolean' && field.value
}

function resetTime(node: LuaNode | undefined): number | undefined {
  const end = numberField(node, 'endtime')
  return end !== undefined && end > 0 ? end * 1000 : undefined
}

function stripGameMarkup(text: string): string {
  return text.replace(/\|c[0-9a-f]{8}|\|r/gi, '').replace(/\|H[^|]*\|h([^|]*)\|h/g, '$1')
}

export function range(current: number | undefined, max: number | undefined): string | undefined {
  return current !== undefined && max !== undefined && max > 0
    ? `${current.toLocaleString('zh-CN')} / ${max.toLocaleString('zh-CN')}`
    : undefined
}

function characterData(
  root: LuaTable,
  section: string,
  { realmId, name }: Pick<CharacterSummary, 'realmId' | 'name'>,
) {
  return valueOf(valueOf(valueOf(root, section), realmId), name)
}

export function readCharacterSummaries(root: LuaTable): CharacterSummary[] {
  const realmNames = valueOf(root, 'realmName')
  const characters: CharacterSummary[] = []
  for (const [realmId, players] of tableEntries(valueOf(root, 'playerInfo'))) {
    if (typeof realmId !== 'number') continue
    const realm = textField(realmNames, realmId) ?? String(realmId)
    for (const [name, info] of tableEntries(players)) {
      if (typeof name !== 'string' || !asTable(info)) continue
      const subject = { realmId, name }
      const data = (section: string) => characterData(root, section, subject)
      const money = asTable(data('MONEY')) ?? asTable(data('Money'))
      const bag = data('bag')
      characters.push({
        realm,
        realmId,
        name,
        classFile: textField(info, 'class'),
        level: numberField(info, 'level'),
        faction: textField(info, 'faction'),
        itemLevel:
          numberField(info, 'iLevel') ??
          asNumber(characterData(root, 'PlayerItemsLevel', { realmId, name })),
        data: availableCharacterData({
          equipment: hasTableData(data('equip')),
          raid: Boolean(
            asTable(data('RaidCD')) ?? asTable(data('FBCD')) ?? asTable(data('worldBossCD')),
          ),
          bags: hasTableData(valueOf(bag, 'bag')),
          bank: hasTableData(valueOf(bag, 'bank')),
          mail: hasTableData(valueOf(bag, 'mail')),
          money: numberField(money, 'money') !== undefined,
          currency: [...tableEntries(money).keys()].some((id) => typeof id === 'number'),
          tasks: hasTableData(data('QuestCD')),
          professions:
            hasTableData(valueOf(money, 'skill')) || hasTableData(data('tradeSkillCooldown')),
        }),
      })
    }
  }
  return characters
}

function readRaids(
  instances: LuaNode | undefined,
  worldBosses: LuaNode | undefined,
  names?: ReadonlyMap<number, string>,
): RaidLock[] | undefined {
  if (!asTable(instances) && !asTable(worldBosses)) return undefined
  const raids: RaidLock[] = []
  for (const [index, entry] of tableEntries(instances)) {
    const id = numberField(entry, 'fbId')
    if (id === undefined) continue
    const isWorldBoss = flag(entry, 'isWorldBoss')
    const difficulty = numberField(entry, 'diff')
    const bosses: RaidBoss[] = []
    for (const boss of tableEntries(valueOf(entry, 'killInfo')).values()) {
      const name = textField(boss, 'name')
      if (name) bosses.push({ name, killed: flag(boss, 'isKilled') })
    }
    raids.push({
      key: `raid:${index}`,
      name:
        (isWorldBoss ? titanWorldBossNames.get(id) : names?.get(id)) ??
        textField(entry, 'name') ??
        (isWorldBoss ? undefined : raidNames.get(id)) ??
        (isWorldBoss ? '其他世界首领' : '其他副本'),
      difficulty: difficultyNames.get(difficulty ?? 0),
      players: numberField(entry, 'num'),
      resetAt: resetTime(entry),
      progress: range(numberField(entry, 'killNum'), numberField(entry, 'bossSum')),
      bosses,
    })
  }
  for (const [key, entry] of tableEntries(worldBosses)) {
    if (typeof key !== 'string' || !asTable(entry)) continue
    raids.push({
      key: `world:${key}`,
      name: worldBossNames.get(key) ?? '其他世界首领',
      resetAt: resetTime(entry),
      bosses: [],
    })
  }
  return raids
}

function readCurrencies(money: LuaNode | undefined): Currency[] {
  const currencies: (Currency & { id: number })[] = []
  for (const [id, currency] of tableEntries(money)) {
    if (typeof id !== 'number' || flag(currency, 'isNotKnow')) continue
    const count = numberField(currency, 'count')
    if (count === undefined) continue
    currencies.push({
      id,
      name:
        textField(currency, 'name') ||
        currencyNames.get(id) ||
        (flag(currency, 'isItem') ? '其他代币' : '其他货币'),
      count,
      weekly: range(numberField(currency, 'weekCount'), numberField(currency, 'weekMax')),
      total: range(numberField(currency, 'totalCount'), numberField(currency, 'totalMax')),
    })
  }
  return currencies.sort((a, b) => a.id - b.id)
}

export function readEquipment(gear: LuaNode | undefined, bag?: LuaNode): Equipment[] {
  const equipment: Equipment[] = []
  for (const [key, entry] of tableEntries(gear)) {
    const slot = typeof key === 'boolean' ? 0 : Number(key)
    const part = equipmentSlots[slot - 1]
    const link = textField(entry, 'link')
    const { name, id, quality } = itemLinkFields(link)
    if (!part || !name || !id) continue
    const itemId = numberField(entry, 'itemID') ?? numberField(entry, 'itemId') ?? id
    const carried = numberField(valueOf(bag, 'bag'), itemId)
    const keyring = numberField(valueOf(bag, 'bagKey'), itemId)
    const bank = numberField(valueOf(bag, 'bank'), itemId)
    const mail = numberField(valueOf(bag, 'mail'), itemId)
    const bags =
      carried !== undefined || keyring !== undefined ? (carried ?? 0) + (keyring ?? 0) : undefined
    equipment.push({
      slot,
      part,
      name,
      link,
      level: numberField(entry, 'level') ?? numberField(entry, 'itemLevel'),
      quality: numberField(entry, 'quality') ?? quality,
      iconTexture: numberField(entry, 'icon'),
      storage:
        bags !== undefined || bank !== undefined || mail !== undefined
          ? { bags, bank, mail }
          : undefined,
    })
  }
  return equipment.sort((a, b) => a.slot - b.slot)
}

function readReputation(bag: LuaNode | undefined): Reputation[] {
  const reputation: Reputation[] = []
  for (const [id, entry] of tableEntries(valueOf(bag, 'faction'))) {
    const name = textField(entry, 'name')
    if (typeof id !== 'number' || !name) continue
    reputation.push({
      id,
      name,
      standing: standings[(numberField(entry, 'standingID') ?? 0) - 1],
      progress: range(numberField(entry, 'currentValue'), numberField(entry, 'maxValue')),
    })
  }
  return reputation.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

function readQuests(data: LuaNode | undefined): Quest[] {
  const quests: Quest[] = []
  for (const [key, entry] of tableEntries(data)) {
    if (typeof key !== 'string' || !asTable(entry)) continue
    quests.push({
      key,
      name: taskNames.get(key) ?? '其他任务',
      resetAt: resetTime(entry),
      count: numberField(entry, 'count'),
      unfinished: flag(entry, 'notFinish'),
    })
  }
  return quests
}

function readProfessions(data: LuaNode | undefined): ProfessionCooldown[] {
  const professions: ProfessionCooldown[] = []
  for (const [key, entry] of tableEntries(data)) {
    if (typeof key !== 'string' || !asTable(entry)) continue
    const resetAt = resetTime(entry)
    const ready = flag(entry, 'ready')
    if (!ready && resetAt === undefined) continue
    professions.push({ key, name: professionNames.get(key) ?? '其他专业冷却', resetAt, ready })
  }
  return professions
}

function readPrimaryProfessions(data: LuaNode | undefined): ProfessionSkill[] | undefined {
  if (!asTable(data)) return undefined
  const professions = [...tableEntries(data)]
    .flatMap(([id, entry]) =>
      typeof id === 'number' && flag(entry, 'isMain') ? [{ id, entry }] : [],
    )
    .sort((a, b) => a.id - b.id)
  return professions.map(({ id, entry }) => ({
    key: id,
    name: primaryProfessionNames.get(id) ?? `专业（${id}）`,
    progress: numberField(entry, 'level')?.toLocaleString('zh-CN'),
  }))
}

export function readOverview(
  root: LuaTable,
  account: string,
  instanceNames?: ReadonlyMap<number, string>,
): OverviewCharacter[] {
  return readCharacterSummaries(root).map((character) => {
    const data = (section: string) => characterData(root, section, character)
    const money = asTable(data('MONEY')) ?? asTable(data('Money'))
    const raids = asTable(data('RaidCD')) ?? asTable(data('FBCD'))
    const bag = data('bag')
    const note = asString(data('roleOverviewNote'))
    const xp = valueOf(valueOf(money, 'xp'), 'perNow')
    const restedXp = asNumber(xp) ?? Number(asString(xp))
    return {
      ...character,
      account,
      // RoleOverview writes floor(GetMoney() / 10000), already in whole gold.
      gold: numberField(money, 'money'),
      note: note ? stripGameMarkup(note).trim() : undefined,
      restedXp: Number.isFinite(restedXp) ? restedXp : undefined,
      raids: readRaids(raids, data('worldBossCD'), instanceNames),
      currencies: readCurrencies(money),
      equipment: readEquipment(data('equip'), bag),
      quests: readQuests(data('QuestCD')),
      professions: readProfessions(data('tradeSkillCooldown')),
      primaryProfessions: readPrimaryProfessions(valueOf(money, 'skill')),
      reputation: readReputation(bag),
    }
  })
}

export function activeRaidLocks(character: OverviewCharacter, now: number): RaidLock[] {
  return character.raids?.filter(({ resetAt }) => resetAt === undefined || resetAt > now) ?? []
}
