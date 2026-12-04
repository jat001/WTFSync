import type { ProfileStatus } from '../composables/useSync'
import type { AccountFailure } from '../core/accounts'
import type { AddonProfile, Character, CharacterDataKind } from '../core/profile'
import {
  foreverCharacterKey,
  foreverRuleset,
  foreverRulesetLabel,
  shortRealmName,
} from './wow-realms'

export const characterDataLabels: Record<CharacterDataKind, string> = {
  equipment: '装备',
  raid: '副本进度',
  bags: '背包',
  bank: '银行',
  money: '金币',
  currency: '货币',
  tasks: '任务',
  professions: '专业',
  mail: '邮件',
  auction: '拍卖',
}

export interface CharacterSource {
  addon: string
  data: CharacterDataKind[]
}

export interface WorkbenchCharacter extends Character {
  key: string
  sources: CharacterSource[]
}

export interface WorkbenchAccount {
  id: string
  modifiedAt: number | null
  characters: WorkbenchCharacter[]
  accountSources: string[]
  failures: { addon: string; failure: AccountFailure }[]
}

type AccountGroup = Omit<WorkbenchAccount, 'characters'> & {
  characters: Map<string, WorkbenchCharacter>
}

function recordedRealm(realm: string, forever: boolean): string {
  const name = shortRealmName(realm.trim())
  if (name === '—' || (forever && /^\d+$/u.test(name))) return ''
  const ruleset = forever && foreverRuleset(name)
  return ruleset ? foreverRulesetLabel(ruleset) : name
}

function mergeCharacter(
  characters: Map<string, WorkbenchCharacter>,
  character: Character,
  addon: string,
  forever: boolean,
) {
  const realm = recordedRealm(character.realm, forever)
  const normalName = character.name.trim().toLowerCase()
  const normalRealm = realm.replace(/[\s-]+/gu, '').toLowerCase()
  const fullName = forever && foreverCharacterKey(character.name)
  const key = fullName || JSON.stringify([normalRealm, normalName])
  const source = { addon, data: character.data ?? [] }
  const existing = characters.get(key)
  if (!existing) {
    characters.set(key, { ...character, key, realm, sources: [source] })
    return
  }
  if (!existing.realm) existing.realm = realm
  existing.classFile ??= character.classFile
  existing.level ??= character.level
  existing.itemLevel ??= character.itemLevel
  const before = existing.sources.find((entry) => entry.addon === addon)
  if (before) before.data = [...new Set([...before.data, ...source.data])]
  else existing.sources.push(source)
}

export function buildWorkbenchAccounts(
  profiles: readonly AddonProfile[],
  statuses: Readonly<Record<string, ProfileStatus>>,
  forever: boolean,
): WorkbenchAccount[] {
  const groups = new Map<string, AccountGroup>()
  for (const { id, requiredAddon } of profiles) {
    for (const account of statuses[id]?.accounts ?? []) {
      if (
        account.failure?.reason === 'missing-source' ||
        account.failure?.reason === 'invalid-name'
      )
        continue
      if (!account.hasData && !account.failure && !account.characters.length) continue
      const group: AccountGroup = groups.get(account.id) ?? {
        id: account.id,
        modifiedAt: null,
        characters: new Map(),
        accountSources: [],
        failures: [],
      }
      groups.set(account.id, group)
      if (
        account.modifiedAt !== null &&
        (group.modifiedAt === null || account.modifiedAt > group.modifiedAt)
      ) {
        group.modifiedAt = account.modifiedAt
      }
      if (account.failure) group.failures.push({ addon: requiredAddon, failure: account.failure })
      else if (account.hasData && !account.characters.length)
        group.accountSources.push(requiredAddon)
      for (const character of account.characters)
        mergeCharacter(group.characters, character, requiredAddon, forever)
    }
  }

  return [...groups.values()]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(({ characters, ...group }) => ({
      ...group,
      characters: [...characters.values()]
        .map((character) => ({
          ...character,
          realm: character.realm || (forever ? foreverRulesetLabel() : ''),
        }))
        .sort(
          (a, b) =>
            a.realm.localeCompare(b.realm, 'zh-CN', { numeric: true }) ||
            (b.level ?? 0) - (a.level ?? 0) ||
            a.name.localeCompare(b.name, 'zh-CN'),
        ),
    }))
}
