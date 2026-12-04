import { expect, it } from 'vite-plus/test'

import { scanAccounts } from '../../src/core/accounts'
import { outputDirOf, runSync } from '../../src/core/engine'
import { joinPath } from '../../src/core/paths'
import { addonDir } from '../../src/core/wow'
import { bagsync } from '../../src/profiles/bagsync'
import { createGame, savedVariablesPath } from '../helpers/game'
import { MemoryFileSystem } from '../helpers/memory-fs'

it('generates a BagSync companion from native inventory records and leaves the original addon and save read-only', async () => {
  const fs = new MemoryFileSystem()
  const game = createGame(fs, { flavor: '_forever_', product: 'wowf', version: '1.60.1.70399' })
  const native = joinPath(addonDir(game, 'BagSync'), 'BagSync.toc')
  const id = '420001#1'
  const save = savedVariablesPath(game, id, 'BagSync.lua')
  const initial = `BagSyncDB = {
    ["options§"] = { privateSetting = true }, ["blacklist§"] = {}, ["savedsearch§"] = {},
    ["Forever RP"] = {
      ["样本 角色"] = { class = "MAGE", faction = "Alliance", bag = { { "123;5" } } },
      ["测试公会©"] = { tabs = { { "456;2" } } },
    },
    ["warband§"] = { tabs = { { "789;8" } } },
  }`
  fs.setFile(native, '## SavedVariables: BagSyncDB')
  fs.setFile(save, initial)

  expect(await scanAccounts(fs, game, bagsync)).toMatchObject([
    {
      id,
      failure: null,
      characters: [{ name: '样本 角色', realm: '角色扮演', classFile: 'MAGE' }],
    },
  ])
  const report = await runSync(fs, { gameDir: game, profile: bagsync, accounts: [id] }, 'manual')
  expect(report.synced).toEqual([id])
  const out = outputDirOf(game, bagsync)
  const toc = fs.getText(joinPath(out, 'BagSyncAccounts.toc'))
  expect(toc).toContain('## RequiredDeps: WTFSyncAccounts')
  expect(toc).toContain('## LoadOnDemand: 1')
  expect(toc).toContain(`${id}.lua`)
  expect(toc).not.toContain('SavedVariables')
  const payload = fs.getText(joinPath(out, `${id}.lua`))
  for (const field of ['"123;5"', '测试公会©', 'warband§']) expect(payload).toContain(field)
  for (const field of ['options§', 'blacklist§', 'savedsearch§'])
    expect(payload).not.toContain(field)
  expect(fs.getText(native)).toBe('## SavedVariables: BagSyncDB')
  expect(fs.getText(save)).toBe(initial)
})
