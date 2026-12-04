import {
  asNumber,
  asString,
  asTable,
  hasTableData,
  sourceText,
  tableEntries,
  valueOf,
} from '../core/lua/ast'
import { quoteLuaString } from '../core/lua/string'
import {
  ProfileDataError,
  availableCharacterData,
  type AccountSource,
  type AddonProfile,
  type Character,
} from '../core/profile'
import { toCrlf } from '../core/text'
import { foreverRuleset, foreverRulesetLabel } from '../lib/wow-realms'
import { createAccountAddon } from './account-addon'

const sourceFile = 'BagSync.lua'
const output = createAccountAddon('BagSyncAccounts')

function readSave(source: AccountSource) {
  const file = source.files.get(sourceFile)
  const root = asTable(file?.chunk.globals.get('BagSyncDB'))
  if (!file || !root) throw new ProfileDataError('BagSync.lua has no BagSyncDB table')
  return { file, root }
}

function realmLabel(realm: string): string {
  if (!realm.startsWith('Forever ')) return realm
  const tag = realm.slice('Forever '.length)
  const ruleset = foreverRuleset(tag === 'RP-PvP' ? 'RPPvP' : tag === 'Hardcore' ? 'HC' : tag)
  return ruleset ? foreverRulesetLabel(ruleset) : realm
}

export const bagsync: AddonProfile<string> = {
  id: 'bagsync',
  name: 'BagSync 库存',
  requiredAddon: 'BagSync',
  sourceFiles: [sourceFile],
  outputDir: 'Interface/AddOns/BagSyncAccounts',

  summarize(source) {
    const { root } = readSave(source)
    const characters: Character[] = []
    for (const [realm, units] of tableEntries(root)) {
      if (typeof realm !== 'string' || realm.includes('§')) continue
      for (const [name, data] of tableEntries(units)) {
        if (typeof name !== 'string' || /[§©]/u.test(name) || !asTable(data)) continue
        characters.push({
          realm: realmLabel(realm),
          name,
          classFile: asString(valueOf(data, 'class')),
          faction: asString(valueOf(data, 'faction')),
          data: availableCharacterData({
            equipment: hasTableData(valueOf(data, 'equip')),
            bags: hasTableData(valueOf(data, 'bag')),
            bank: hasTableData(valueOf(data, 'bank')) || hasTableData(valueOf(data, 'reagents')),
            money: asNumber(valueOf(data, 'money')) !== undefined,
            currency: hasTableData(valueOf(data, 'currency')),
            professions: hasTableData(valueOf(data, 'professions')),
            mail: hasTableData(valueOf(data, 'mailbox')),
            auction: hasTableData(valueOf(valueOf(data, 'auction'), 'bag')),
          }),
        })
      }
    }
    return characters
  },

  hasData(source) {
    const { root } = readSave(source)
    const warband = valueOf(root, 'warband§')
    return (
      hasTableData(valueOf(warband, 'tabs')) ||
      (asNumber(valueOf(warband, 'money')) ?? 0) > 0 ||
      [...tableEntries(root)].some(
        ([realm, units]) =>
          typeof realm === 'string' &&
          !realm.includes('§') &&
          [...tableEntries(units)].some(
            ([unit, data]) => typeof unit === 'string' && !unit.includes('§') && hasTableData(data),
          ),
      )
    )
  },

  prepare(source) {
    const { file, root } = readSave(source)
    const records = [...tableEntries(root)].flatMap(([key, entry]) => {
      if (typeof key !== 'string' || (key.includes('§') && key !== 'warband§') || !asTable(entry))
        return []
      return [`[${quoteLuaString(key)}] = ${sourceText(file.chunk, entry.start, entry.end)},`]
    })
    const account = quoteLuaString(source.id)
    const updatedAt = file.modifiedAt ?? 0
    return toCrlf(
      `local _, ns = ...\nif ns and ns.accounts then\n    table.insert(ns.accounts, { id = ${account}, updatedAt = ${updatedAt}, realms = {\n${records.join('\n')}\n    } })\nend\n`,
    )
  },

  render: output.render,
  syncedAccounts: output.syncedAccounts,
  supportingAddon: output.supportingAddon,
}
