import {
  asNumber,
  asString,
  asTable,
  hasTableData,
  sourceText,
  tableEntries,
  valueOf,
} from '../../core/lua/ast'
import { quoteLuaString } from '../../core/lua/string'
import {
  ProfileDataError,
  availableCharacterData,
  type AccountSource,
  type AddonProfile,
  type Character,
} from '../../core/profile'
import { toCrlf } from '../../core/text'
import { foreverRuleset, foreverRulesetLabel } from '../../lib/wow-realms'
import { createAccountAddon } from '../account-addon'
import { readSyndicatorCharacterIdentity, syndicator } from './inventory'

const output = createAccountAddon('SyndicatorAccounts')

function readSave(source: AccountSource) {
  const file = source.files.get(syndicator.sourceFiles[0])
  const root = asTable(file?.chunk.globals.get('SYNDICATOR_DATA'))
  if (!file || !root) throw new ProfileDataError('Syndicator.lua has no SYNDICATOR_DATA table')
  return { file, root }
}

export const syndicatorSync: AddonProfile<string> = {
  id: 'syndicator',
  name: 'Syndicator 库存',
  requiredAddon: 'Syndicator',
  sourceFiles: syndicator.sourceFiles,
  outputDir: 'Interface/AddOns/SyndicatorAccounts',

  summarize(source) {
    const { root } = readSave(source)
    const characters: Character[] = []
    for (const entry of tableEntries(valueOf(root, 'Characters')).values()) {
      const { name, realm } = readSyndicatorCharacterIdentity(entry)
      if (!name) continue
      const details = valueOf(entry, 'details')
      const ruleset = foreverRuleset(realm)
      characters.push({
        name,
        realm: ruleset ? foreverRulesetLabel(ruleset) : realm || '—',
        classFile: asString(valueOf(details, 'class')),
        data: availableCharacterData({
          equipment: hasTableData(valueOf(entry, 'equipped')),
          bags: hasTableData(valueOf(entry, 'bags')),
          bank: hasTableData(valueOf(entry, 'bank')) || hasTableData(valueOf(entry, 'bankTabs')),
          money: asNumber(valueOf(entry, 'money')) !== undefined,
          currency: hasTableData(valueOf(entry, 'currencies')),
          mail: hasTableData(valueOf(entry, 'mail')),
          auction: hasTableData(valueOf(entry, 'auctions')),
        }),
      })
    }
    return characters
  },

  hasData(source) {
    const { root } = readSave(source)
    const warband = valueOf(root, 'Warband')
    const bank = asTable(valueOf(warband, 1)) ?? warband
    return (
      ['Characters', 'Guilds'].some((section) =>
        [...tableEntries(valueOf(root, section)).values()].some(hasTableData),
      ) ||
      hasTableData(valueOf(bank, 'bank')) ||
      (asNumber(valueOf(bank, 'money')) ?? 0) > 0
    )
  },

  prepare(source) {
    const { file, root } = readSave(source)
    const inventories = ['Characters', 'Guilds', 'Warband'].flatMap((key) => {
      const table = asTable(valueOf(root, key))
      return table ? [`${key} = ${sourceText(file.chunk, table.start, table.end)},`] : []
    })
    const id = quoteLuaString(source.id)
    const updatedAt = file.modifiedAt ?? 0
    return toCrlf(
      `local _, ns = ...\nif ns and ns.accounts then\n    table.insert(ns.accounts, { id = ${id}, updatedAt = ${updatedAt}, data = {\n${inventories.join('\n')}\n    } })\nend\n`,
    )
  },

  render: output.render,
  syncedAccounts: output.syncedAccounts,
  supportingAddon: output.supportingAddon,
}
