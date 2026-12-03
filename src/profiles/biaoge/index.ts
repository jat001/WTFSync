import loaderTemplate from '../../../addons/BiaoGeAccounts/BiaoGeAccounts.lua?raw'
import tocTemplate from '../../../addons/BiaoGeAccounts/BiaoGeAccounts.toc?raw'
import { loadAccountSourceWithRetry } from '../../core/accounts'
import type { FileSystem } from '../../core/fs'
import { asTable, fieldOf, sourceText, type LuaChunk, type LuaTable } from '../../core/lua/ast'
import { quoteLuaString } from '../../core/lua/string'
import { basename } from '../../core/paths'
import {
  ProfileDataError,
  type AccountSource,
  type AddonProfile,
  type Character,
} from '../../core/profile'
import { foreverCharacterKey } from '../../lib/wow-realms'
import { createAccountAddon } from '../account-addon'
import { loadForeverRulesets } from '../syndicator/rulesets'
import { readBGNextOverview } from './bgnext-overview'
import { readBills } from './bills'
import { readCharacterSummaries, readOverview } from './overview'
import { loadRaidCatalog, type RaidCatalog } from './raid-catalog'

/**
 * BGLite stores account data in the `BiaoGe` SavedVariables table. Its
 * RoleOverview extension reads the existing `BiaoGeAccounts` format for
 * data from other accounts, so this profile reuses that loader and format.
 */

export const BGLITE_SAVE_FILE = 'BGLite.lua'
export const BGNEXT_SAVE_FILE = 'BGNext.lua'
export const biaogeSaveFiles = [BGLITE_SAVE_FILE, BGNEXT_SAVE_FILE] as const
export type BiaoGeSaveFile = (typeof biaogeSaveFiles)[number]

const GLOBAL_NAME = 'BiaoGe'
const CRLF = '\r\n'
const output = createAccountAddon('BiaoGeAccounts', loaderTemplate, tocTemplate)

/** Field the loader adds itself; it is injected, not copied. */
const ACCOUNT_NAME_KEY = 'accountName'

/** Field whitelist from the loader template (`local tbl = { ... }`). */
export function parseLoaderKeys(loader: string): string[] {
  const match = /local\s+tbl\s*=\s*\{([^}]*)\}/.exec(loader)
  if (!match) throw new Error('loader template has no field whitelist')
  return [...(match[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? '')
}

/**
 * Top-level fields of `BiaoGe` copied into each account file, in order.
 * Derived from the loader so the two can never drift apart.
 */
export const EXPORT_KEYS: readonly string[] = parseLoaderKeys(loaderTemplate).filter(
  (key) => key !== ACCOUNT_NAME_KEY,
)

export function readBiaoGeSave(source: AccountSource, name: BiaoGeSaveFile = BGLITE_SAVE_FILE) {
  const file = source.files.get(name)
  const root = asTable(file?.chunk.globals.get(GLOBAL_NAME))
  if (!file || !root) {
    throw new ProfileDataError(`${name} does not define ${GLOBAL_NAME}`)
  }
  return { ...file, root }
}

export function bgNextSaveSource(gameDir: string) {
  return {
    sourceFiles: [BGNEXT_SAVE_FILE],
    summarize(source: AccountSource): Character[] {
      const { root } = readBiaoGeSave(source, BGNEXT_SAVE_FILE)
      return readBGNextOverview(root, source.id, basename(gameDir))
    },
  }
}

export function loadBiaoGeRaidCatalog(fs: FileSystem, gameDir: string, file: BiaoGeSaveFile) {
  return loadRaidCatalog(fs, gameDir, file === BGNEXT_SAVE_FILE ? 'BGNext' : 'BGLite')
}

export async function loadBiaoGeOverview(
  fs: FileSystem,
  gameDir: string,
  id: string,
  name: BiaoGeSaveFile = BGLITE_SAVE_FILE,
  catalog?: RaidCatalog,
) {
  const { root, modifiedAt } = readBiaoGeSave(
    await loadAccountSourceWithRetry(fs, gameDir, { sourceFiles: [name] }, id),
    name,
  )
  const raids = catalog ?? (await loadBiaoGeRaidCatalog(fs, gameDir, name))
  const characters =
    name === BGNEXT_SAVE_FILE
      ? readBGNextOverview(root, id, basename(gameDir), raids)
      : readOverview(root, id, raids.instances)
  const missingRulesets = characters.filter(
    ({ family, ruleset }) => family === 'forever' && !ruleset,
  )
  if (missingRulesets.length) {
    const rulesets = await loadForeverRulesets(fs, gameDir, id)
    for (const character of missingRulesets) {
      const key = foreverCharacterKey(character.name)
      if (key) character.ruleset = rulesets.get(key) ?? undefined
    }
  }
  return { modifiedAt, characters }
}

export async function loadBiaoGeBills(
  fs: FileSystem,
  gameDir: string,
  id: string,
  name: BiaoGeSaveFile = BGLITE_SAVE_FILE,
  catalog?: RaidCatalog,
) {
  const { root } = readBiaoGeSave(
    await loadAccountSourceWithRetry(fs, gameDir, { sourceFiles: [name] }, id),
    name,
  )
  const raids = catalog ?? (await loadBiaoGeRaidCatalog(fs, gameDir, name))
  return readBills(root, id, raids.bills, name === BGNEXT_SAVE_FILE ? 'BGNext' : undefined)
}

/**
 * Data file of one account: each exported field's original text wrapped in
 * `table.insert(_BiaoGeAccounts, { ... })`, with the account name injected
 * into `playerInfo`.
 */
export function renderAccountFile(account: string, chunk: LuaChunk, root: LuaTable): string {
  const blocks: string[] = []
  for (const key of EXPORT_KEYS) {
    const field = fieldOf(root, key)
    if (!field) continue
    let text: string
    if (key === 'playerInfo' && field.value.kind === 'table') {
      // Insert right before the table's closing brace.
      const brace = field.value.end - 1
      const entry = `[${quoteLuaString(ACCOUNT_NAME_KEY)}]=${quoteLuaString(account)},`
      text = sourceText(chunk, field.start, brace) + entry + sourceText(chunk, brace, field.end)
    } else {
      text = sourceText(chunk, field.start, field.end)
    }
    blocks.push(`table.insert(_BiaoGeAccounts, {${CRLF}    ${text}${CRLF}})`)
  }
  return `if not _BiaoGeAccounts then return end${CRLF}${blocks.join(CRLF)}`
}

/**
 * The template toc up to its loader line, followed by the account files,
 * with `{{INTERFACE}}` set to the installed client's interface version.
 */
export const renderToc = output.renderToc

function summarize(source: AccountSource): Character[] {
  const { root } = readBiaoGeSave(source)
  return readCharacterSummaries(root).map(({ realmId: _realmId, ...character }) => character)
}

export const biaoge: AddonProfile<string> = {
  // Keep the stored profile ID so existing account selections still apply.
  id: 'biaoge',
  name: 'BGLite 金团表格',
  requiredAddon: 'BGLite',
  sourceFiles: [BGLITE_SAVE_FILE],
  outputDir: 'Interface/AddOns/BiaoGeAccounts',

  summarize,

  prepare(source) {
    const { chunk, root } = readBiaoGeSave(source)
    return renderAccountFile(source.id, chunk, root)
  },

  render: output.render,
  syncedAccounts: output.syncedAccounts,
}
