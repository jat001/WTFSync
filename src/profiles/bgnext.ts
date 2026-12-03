import loaderTemplate from '../../addons/BGNextAccounts/BGNextAccounts.lua?raw'
import tocTemplate from '../../addons/BGNextAccounts/BGNextAccounts.toc?raw'
import { asTable, sourceText, valueOf } from '../core/lua/ast'
import { quoteLuaString } from '../core/lua/string'
import { ProfileDataError, type AddonProfile } from '../core/profile'
import { toCrlf } from '../core/text'
import { createAccountAddon } from './account-addon'
import { BGNEXT_SAVE_FILE, bgNextSaveSource, readBiaoGeSave } from './biaoge'

const output = createAccountAddon('BGNextAccounts', loaderTemplate, tocTemplate)

export const bgnext: AddonProfile<string> = {
  ...bgNextSaveSource(''),
  id: 'bgnext',
  name: 'BGNext 金团表格',
  requiredAddon: 'BGNext',
  outputDir: 'Interface/AddOns/BGNextAccounts',

  prepare(source) {
    const { chunk, root } = readBiaoGeSave(source, BGNEXT_SAVE_FILE)
    const characters = asTable(valueOf(valueOf(root, 'BGNext'), 'ownCharacters'))
    if (!characters) throw new ProfileDataError('BGNext.lua has no ownCharacters table')
    const snapshots = sourceText(chunk, characters.start, characters.end)
    const account = quoteLuaString(source.id)
    return toCrlf(
      `local _, ns = ...\nif ns and ns.accounts then\n    table.insert(ns.accounts, { id = ${account}, families = ${snapshots} })\nend\n`,
    )
  },

  render: output.render,
  syncedAccounts: output.syncedAccounts,
}
