import {
  asNumber,
  asString,
  asTable,
  hasTableData,
  tableEntries,
  valueOf,
  type LuaNode,
  type LuaTable,
} from '../../core/lua/ast'
import { availableCharacterData } from '../../core/profile'
import { foreverRuleset } from '../../lib/wow-realms'
import { currencyNames, difficultyNames } from './overview-names'
import {
  numberField,
  range,
  readEquipment,
  type OverviewCharacter,
  type ProfessionSkill,
  type RaidLock,
} from './overview'
import type { RaidCatalog } from './raid-catalog'

const currencyLabels = new Map([
  ['undermineReal', '安德麦雷亚尔'],
  ['honorPoints', '荣誉点数'],
  ['merchantsFavor', '商人青睐'],
])

const activityLabels = new Map([['bootyBayWeekly', '藏宝海湾周常']])
const cooldownLabels = new Map([
  ['transmute', '炼金转化'],
  ['mooncloth', '月布'],
  ['saltShaker', '筛盐'],
  ['ironToGold', '点铁成金'],
  ['mithrilToTruesilver', '转化秘银'],
])
const secondarySkillLabels = new Map([
  ['cooking', '烹饪'],
  ['firstAid', '急救'],
  ['fishing', '钓鱼'],
  ['archaeology', '考古学'],
])

function timeField(entry: LuaNode, key: string): number | undefined {
  const seconds = numberField(entry, key)
  return seconds !== undefined && seconds > 0 && seconds < 253_402_300_800
    ? seconds * 1000
    : undefined
}

function readRaid(key: string, name: string, entry: LuaNode): RaidLock {
  const difficulty = numberField(entry, 'difficulty')
  const bosses = []
  for (const boss of tableEntries(valueOf(entry, 'encounters')).values()) {
    const name = asString(valueOf(boss, 'name'))
    const killed = valueOf(boss, 'killed')
    if (name && killed?.kind === 'boolean') bosses.push({ name, killed: killed.value })
  }
  return {
    key,
    name,
    difficulty: asString(valueOf(entry, 'difficultyLabel')) ?? difficultyNames.get(difficulty ?? 0),
    resetAt: timeField(entry, 'resetsAt'),
    progress:
      range(numberField(entry, 'progress'), numberField(entry, 'total')) ??
      range(numberField(entry, 'completedParts'), numberField(entry, 'totalParts')),
    bosses,
  }
}

function readRaids(
  states: LuaNode | undefined,
  family: string,
  catalog?: RaidCatalog,
): RaidLock[] | undefined {
  if (!asTable(states)) return undefined
  const raids: RaidLock[] = []
  for (const [key, entry] of tableEntries(states)) {
    if (typeof key !== 'string' || entry.kind !== 'table') continue
    const name = catalog?.roleRaids.get(family)?.get(key) ?? catalog?.bills.get(key)?.name ?? key
    const difficulties = [...tableEntries(valueOf(entry, 'difficulties'))].filter(
      ([, state]) => state.kind === 'table',
    )
    if (difficulties.length) {
      for (const [index, state] of difficulties)
        raids.push(readRaid(`${key}:${index}`, name, state))
    } else {
      raids.push(readRaid(key, name, entry))
    }
  }
  return raids
}

function readCurrencies(data: LuaNode | undefined): OverviewCharacter['currencies'] {
  const currencies: OverviewCharacter['currencies'] = []
  for (const [id, entry] of tableEntries(data)) {
    if (typeof id === 'boolean') continue
    const count = asNumber(entry) ?? numberField(entry, 'quantity')
    if (count === undefined || !Number.isFinite(count)) continue
    const name = typeof id === 'string' ? currencyLabels.get(id) : currencyNames.get(id)
    currencies.push({
      id,
      name: name ?? `其他货币（${id}）`,
      count,
      weekly: range(
        numberField(entry, 'quantityEarnedThisWeek'),
        numberField(entry, 'maxWeeklyQuantity'),
      ),
      total: range(count, numberField(entry, 'maxQuantity')),
    })
  }
  return currencies
}

function readActivities(data: LuaNode | undefined): OverviewCharacter['quests'] {
  const quests: OverviewCharacter['quests'] = []
  for (const [key, entry] of tableEntries(data)) {
    if (typeof key !== 'string') continue
    const status = asString(valueOf(entry, 'status'))
    if (status !== 'completed' && status !== 'incomplete') continue
    quests.push({
      key,
      name: activityLabels.get(key) ?? key,
      resetAt: timeField(entry, 'resetsAt'),
      unfinished: status === 'incomplete',
    })
  }
  return quests
}

function readCooldowns(data: LuaNode | undefined): OverviewCharacter['professions'] {
  const cooldowns: OverviewCharacter['professions'] = []
  for (const [key, entry] of tableEntries(data)) {
    if (typeof key !== 'string') continue
    const flag = valueOf(entry, 'ready')
    const ready = flag?.kind === 'boolean' && flag.value
    const resetAt = timeField(entry, 'endsAt')
    if (ready || resetAt !== undefined)
      cooldowns.push({ key, name: cooldownLabels.get(key) ?? key, ready, resetAt })
  }
  return cooldowns
}

function skillProgress(data: LuaNode | undefined): string | undefined {
  const count = numberField(data, 'skill')
  return range(count, numberField(data, 'maxSkill')) ?? count?.toLocaleString('zh-CN')
}

function readPrimaryProfessions(data: LuaNode | undefined): ProfessionSkill[] | undefined {
  if (!asTable(data)) return undefined
  const skills: ProfessionSkill[] = []
  for (const slot of [1, 2]) {
    const entry = valueOf(data, slot)
    const name = asString(valueOf(entry, 'name'))?.trim()
    if (name) skills.push({ key: slot, name, progress: skillProgress(entry) })
  }
  return skills
}

function readSecondarySkills(data: LuaNode | undefined): ProfessionSkill[] {
  const skills: ProfessionSkill[] = []
  for (const [key, entry] of tableEntries(data)) {
    if (typeof key !== 'string') continue
    const name = asString(valueOf(entry, 'name')) ?? secondarySkillLabels.get(key)
    const progress = skillProgress(entry)
    if (name && progress !== undefined) skills.push({ key, name, progress })
  }
  return skills
}

export function readBGNextOverview(
  root: LuaTable,
  account: string,
  flavor: string,
  catalog?: RaidCatalog,
): OverviewCharacter[] {
  const characters: OverviewCharacter[] = []
  const families = valueOf(valueOf(root, 'BGNext'), 'ownCharacters')
  for (const [family, realms] of tableEntries(families)) {
    if (typeof family !== 'string' || (flavor === '_forever_' && family !== 'forever')) continue
    for (const [realmId, players] of tableEntries(realms)) {
      if (typeof realmId !== 'number') continue
      for (const [name, entry] of tableEntries(players)) {
        if (typeof name !== 'string' || !name || entry.kind !== 'table') continue
        const savedRealmName = asString(valueOf(entry, 'realmName'))
        const realm =
          savedRealmName ||
          asString(valueOf(valueOf(root, 'realmName'), realmId)) ||
          String(realmId)
        const copper = numberField(entry, 'money')
        characters.push({
          account,
          family,
          realmId,
          realm,
          name,
          ruleset: family === 'forever' ? foreverRuleset(savedRealmName) : undefined,
          classFile: asString(valueOf(entry, 'class')),
          faction: asString(valueOf(entry, 'faction')),
          level: numberField(entry, 'level'),
          itemLevel: numberField(entry, 'itemLevel'),
          data: availableCharacterData({
            equipment: hasTableData(valueOf(entry, 'equipment')),
            raid: Boolean(asTable(valueOf(entry, 'raidStates'))),
            money: copper !== undefined,
            currency: hasTableData(valueOf(entry, 'currencies')),
            tasks: hasTableData(valueOf(entry, 'activityStates')),
            professions: ['professions', 'secondarySkills', 'professionCooldowns'].some((section) =>
              hasTableData(valueOf(entry, section)),
            ),
          }),
          gold: copper === undefined ? undefined : copper / 10_000,
          restedXp: numberField(entry, 'restXpPercent'),
          raids: readRaids(valueOf(entry, 'raidStates'), family, catalog),
          currencies: readCurrencies(valueOf(entry, 'currencies')),
          equipment: readEquipment(valueOf(entry, 'equipment')),
          quests: readActivities(valueOf(entry, 'activityStates')),
          professions: readCooldowns(valueOf(entry, 'professionCooldowns')),
          primaryProfessions: readPrimaryProfessions(valueOf(entry, 'professions')),
          secondarySkills: readSecondarySkills(valueOf(entry, 'secondarySkills')),
          reputation: [],
        })
      }
    }
  }
  return characters
}
