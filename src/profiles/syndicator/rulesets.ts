import { loadAccountSource } from '../../core/accounts'
import type { FileSystem } from '../../core/fs'
import { tableEntries, valueOf } from '../../core/lua/ast'
import { foreverCharacterKey, foreverRuleset, type ForeverRuleset } from '../../lib/wow-realms'
import { readSyndicatorCharacterIdentity, syndicator } from './inventory'

/** Forever's Syndicator snapshots save the ruleset in the realm field. */
export async function loadForeverRulesets(fs: FileSystem, gameDir: string, account: string) {
  const source = await loadAccountSource(fs, gameDir, syndicator, account).catch(() => undefined)
  const root = source?.files.get(syndicator.sourceFiles[0])?.chunk.globals.get('SYNDICATOR_DATA')
  const rulesets = new Map<string, ForeverRuleset | null>()
  for (const character of tableEntries(valueOf(root, 'Characters')).values()) {
    const { name, realm } = readSyndicatorCharacterIdentity(character)
    const key = name && foreverCharacterKey(name)
    const ruleset = foreverRuleset(realm)
    if (!key || !ruleset) continue
    const existing = rulesets.get(key)
    rulesets.set(key, existing === undefined || existing === ruleset ? ruleset : null)
  }
  return rulesets
}
