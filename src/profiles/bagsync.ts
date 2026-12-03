import loaderTemplate from '../../addons/BagSyncAccounts/BagSyncAccounts.lua?raw'
import tocTemplate from '../../addons/BagSyncAccounts/BagSyncAccounts.toc?raw'
import { asString, asTable, sourceText, tableEntries, valueOf } from '../core/lua/ast'
import { quoteLuaString } from '../core/lua/string'
import {
  ProfileDataError,
  type AccountSource,
  type AddonProfile,
  type Character,
} from '../core/profile'
import { toCrlf } from '../core/text'
import { foreverRuleset, foreverRulesetLabel } from '../lib/wow-realms'
import { createAccountAddon } from './account-addon'

const sourceFile = 'BagSync.lua'
const output = createAccountAddon('BagSyncAccounts', loaderTemplate, tocTemplate)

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
        })
      }
    }
    return characters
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
}
