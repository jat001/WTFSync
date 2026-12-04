import { describe, expect, it } from 'vite-plus/test'

import bridgeTemplate from '../../../addons/WTFSyncAccounts/BGLite.lua?raw'
import loaderTemplate from '../../../addons/WTFSyncAccounts/Payload.lua?raw'
import tocTemplate from '../../../addons/WTFSyncAccounts/Payload.toc?raw'
import { runSync } from '../../../src/core/engine'
import { parseLuaSource, parseSavedVariables } from '../../../src/core/lua/parser'
import { MemoryFileSystem } from '../../helpers/memory-fs'
import type { AccountSource } from '../../../src/core/profile'
import { toCrlf } from '../../../src/core/text'
import { createGame, savedVariablesPath } from '../../helpers/game'
import { biaoge, EXPORT_KEYS, parseLoaderKeys, renderToc } from '../../../src/profiles/biaoge/index'
import { expectedAccountFile, generateAccount } from '../../helpers/biaoge'

const CLIENT = { version: '3.80.2.12345', interfaceVersion: 38002 }

function accountSource(id: string, text: string): AccountSource {
  return {
    id,
    files: new Map([['BGLite.lua', { chunk: parseSavedVariables(text), modifiedAt: null }]]),
  }
}

/** The toc for the given account files, built straight from the template. */
function expectedToc(accountFiles: string[]): string {
  return toCrlf(tocTemplate)
    .replace('{{INTERFACE}}', String(CLIENT.interfaceVersion))
    .replace('{{HOST}}', 'BGLite')
    .replace('{{ADDON}}', 'BiaoGeAccounts')
    .replace(
      /BiaoGeAccounts\.lua(?:\r\n)*$/,
      ['BiaoGeAccounts.lua', '', ...accountFiles].join('\r\n'),
    )
}

describe('EXPORT_KEYS', () => {
  it('exports only game data from the bridge whitelist', () => {
    expect(parseLoaderKeys(bridgeTemplate)).toEqual(EXPORT_KEYS)
    expect(EXPORT_KEYS).toEqual([
      'PlayerItemsLevel',
      'playerInfo',
      'FBCD',
      'Money',
      'QuestCD',
      'tradeSkillCooldown',
      'HistoryList',
      'History',
      'equip',
      'realmName',
      'bag',
      'RaidCD',
      'MONEY',
      'worldBossCD',
      'roleOverviewNote',
      'buffCD',
      'legendaryCloak',
    ])
  })
})

describe('BGLite profile', () => {
  it('writes one namespaced payload record per account', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const account = generateAccount(`10000000${seed}#1`, seed)
      const data = biaoge.prepare(accountSource(account.id, account.source))
      expect(data, `seed ${seed}`).toBe(expectedAccountFile(account))
    }
  })

  it('rejects files without the BiaoGe table', () => {
    expect(() => biaoge.prepare(accountSource('1#1', 'Other = {}'))).toThrow(
      'BGLite.lua does not define BiaoGe',
    )
  })

  it('produces loadable account files when the player table has no trailing comma', () => {
    const source = accountSource('1#1', 'BiaoGe = { playerInfo = { [0] = { Demo = {} } } }')
    const output = biaoge.prepare(source)
    expect(output).toContain('id = "1#1", data = {')
    expect(output).toContain('["playerInfo"] = { [0] = { Demo = {} } },')
    expect(() => parseLuaSource(new TextEncoder().encode(output))).not.toThrow()
  })

  it('summarizes characters', () => {
    const account = generateAccount('100000001#1', 7)
    expect(biaoge.summarize(accountSource(account.id, account.source))).toMatchObject(
      account.characters.map(({ realm, name, classFile, level, faction, itemLevel }) => ({
        realm,
        name,
        classFile,
        level,
        faction,
        itemLevel,
      })),
    )
  })

  it('fills the interface version into the toc', () => {
    const toc = renderToc(['1#1.lua', '2#1.lua'], CLIENT.interfaceVersion)
    expect(toc).toBe(expectedToc(['1#1.lua', '2#1.lua']))
    expect(toc).toContain('## Interface: 38002\r\n')
    expect(toc).toContain('\r\n## RequiredDeps: WTFSyncAccounts\r\n')
    expect(toc).toContain('\r\n## LoadOnDemand: 1\r\n')
    expect(toc).not.toContain('{{')
  })

  it('keeps failed accounts that have a file and removes deselected ones', () => {
    const existing = {
      files: new Map([
        ['BiaoGeAccounts.toc', renderToc(['1#1.lua', '2#1.lua', '3#1.lua'], 1)],
        ['2#1.lua', 'old'],
        ['3#1.lua', 'old'],
      ]),
    }
    const output = biaoge.render({
      accounts: [{ id: '1#1', data: 'new' }],
      failed: ['2#1', '4#1'],
      existing,
      client: CLIENT,
    })
    expect(output.files.map((f) => f.name)).toEqual([
      '1#1.lua',
      'BiaoGeAccounts.lua',
      'BiaoGeAccounts.toc',
    ])
    expect(output.files[2]?.text).toBe(expectedToc(['1#1.lua', '2#1.lua']))
    expect(output.remove).toEqual(['3#1.lua'])
    expect(biaoge.syncedAccounts?.(existing)).toEqual(['1#1', '2#1', '3#1'])

    const previousToc = renderToc(['2#1.lua'], 1).replace(
      'X-WTFSync-Payload: 2',
      'X-WTFSync-Payload: 1',
    )
    const previousVersion = {
      files: new Map([
        ['BiaoGeAccounts.toc', previousToc],
        ['2#1.lua', 'previous payload'],
      ]),
    }
    expect(biaoge.syncedAccounts?.(previousVersion)).toEqual([])
    const regenerated = biaoge.render({
      accounts: [],
      failed: ['2#1'],
      existing: previousVersion,
      client: CLIENT,
    })
    expect(regenerated.files.find(({ name }) => name.endsWith('.toc'))?.text).not.toContain(
      '2#1.lua',
    )
    expect(regenerated.remove).toEqual([])
  })

  it('syncs BGLite accounts and writes the launcher without migrating sibling addons', async () => {
    const fs = new MemoryFileSystem()
    const gameDir = createGame(fs, { version: CLIENT.version })
    fs.setFile(`${gameDir}\\Interface\\AddOns\\BGLite\\BGLite.toc`, '## SavedVariables: BiaoGe')
    const accounts = [11, 12, 13].map((seed) => generateAccount(`2000000${seed}#1`, seed))
    for (const account of accounts) {
      fs.setFile(savedVariablesPath(gameDir, account.id, 'BGLite.lua'), account.source)
      fs.setFile(savedVariablesPath(gameDir, account.id, 'BiaoGe.lua'), 'BiaoGe = {}')
    }
    const ids = accounts.map((account) => account.id)
    const accountFiles = ids.map((id) => `${id}.lua`)
    const task = { gameDir, profile: biaoge, accounts: ids }
    const out = `${gameDir}\\Interface\\AddOns\\BiaoGeAccounts`
    const tocPath = `${out}\\BiaoGeAccounts.toc`
    const oldSyndicator = `${gameDir}\\Interface\\AddOns\\SyndicatorAccounts`
    const oldSyndicatorToc = `${oldSyndicator}\\SyndicatorAccounts.toc`
    const legacyToc =
      '## Author: WTFSync\n## RequiredDeps: Syndicator\nSyndicatorAccounts.lua\n100#1.lua'
    fs.setFile(oldSyndicatorToc, legacyToc)
    fs.setFile(`${oldSyndicator}\\100#1.lua`, '-- keep existing inventory bytes')

    const report = await runSync(fs, task, 'manual')
    expect(report.profileId).toBe('biaoge')
    expect(report.failed).toEqual([])
    for (const account of accounts) {
      expect(fs.getText(`${out}\\${account.id}.lua`)).toBe(expectedAccountFile(account))
    }
    expect(fs.getText(`${out}\\BiaoGeAccounts.lua`)).toBe(toCrlf(loaderTemplate))
    expect(fs.getText(tocPath)).toBe(expectedToc(accountFiles))
    const launcher = fs.getText(
      `${gameDir}\\Interface\\AddOns\\WTFSyncAccounts\\WTFSyncAccounts.toc`,
    )
    expect(launcher).toContain('## Group: WTFSyncAccounts')
    expect(launcher).toContain('Bootstrap.lua')
    for (const file of accountFiles) expect(launcher).not.toContain(file)
    expect(fs.getText(oldSyndicatorToc)).toBe(legacyToc)
    expect(fs.getText(`${oldSyndicator}\\100#1.lua`)).toBe('-- keep existing inventory bytes')

    const again = await runSync(fs, task, 'manual')
    expect(again.written).toEqual([])
  })
})
