import { expect, it, vi } from 'vite-plus/test'

import { joinPath } from '../../src/core/paths'
import { createGame, savedVariablesPath, TEST_ROOT } from '../helpers/game'
import { MemoryFileSystem } from '../helpers/memory-fs'

const fs = new MemoryFileSystem()
const realAccounts = ['200000001#1', '200000002#2']
const char = 'BiaoGe = { playerInfo = { [7] = { Star = { class = "MAGE" } } } }'

vi.mock('../../src/lib/tauri', () => ({ isTauri: true }))
vi.mock('../../src/lib/fs', () => ({ allowFsDirectories: async () => [] }))
vi.mock('../../src/core/tauri-fs', () => ({ tauriFs: fs }))
vi.mock('@tauri-apps/plugin-store', () => ({
  Store: {
    load: async () => ({
      get: async () => ({
        wowRoot: TEST_ROOT,
        flavor: '_classic_titan_',
        autoSync: false,
        selections: { '_classic_titan_/biaoge': [realAccounts[0]] },
      }),
      set: vi.fn(),
      save: vi.fn(),
    }),
  },
}))

it('syncs every installed addon with account data and keeps unreadable prior exports', async () => {
  const game = createGame(fs)
  fs.setFile(joinPath(game, 'Interface', 'AddOns', 'BGLite', 'BGLite.toc'), '')
  fs.setFile(joinPath(game, 'Interface', 'AddOns', 'Syndicator', 'Syndicator.toc'), '')
  fs.setFile(joinPath(game, 'Interface', 'AddOns', 'BagSync', 'BagSync.toc'), '')
  for (const id of realAccounts) fs.setFile(savedVariablesPath(game, id, 'BGLite.lua'), char)
  fs.setFile(
    savedVariablesPath(game, realAccounts[0], 'Syndicator.lua'),
    'SYNDICATOR_DATA = { Characters = { ["Star-Test"] = { details = { character = "Star", realm = "Test" }, bags = { {} } } } }',
  )
  fs.setFile(
    savedVariablesPath(game, realAccounts[1], 'Syndicator.lua'),
    'SYNDICATOR_DATA = { Characters = {}, Guilds = {}, Warband = { { bank = {}, money = 0 } } }',
  )
  fs.setFile(
    savedVariablesPath(game, realAccounts[0], 'BagSync.lua'),
    'BagSyncDB = { ["options§"] = {} }',
  )
  // Data for an uninstalled addon remains visible, without producing an unusable export.
  fs.setFile(
    savedVariablesPath(game, realAccounts[0], 'BGNext.lua'),
    'BiaoGe = { BGNext = { ownCharacters = { titan = { [7] = { Star = { player = "Star", realmId = 7 } } } } } }',
  )

  const { useSync } = await import('../../src/composables/useSync')
  const { biaoge } = await import('../../src/profiles/biaoge')
  const state = useSync()
  await vi.waitFor(() => expect(state.statuses.value[biaoge.id]?.accounts).toHaveLength(2))
  const first = await state.sync('manual')
  expect(first?.outcomes.map(({ profile, report }) => [profile.id, report?.synced])).toEqual([
    ['biaoge', realAccounts],
    ['syndicator', [realAccounts[0]]],
  ])
  expect(state.activity.value[0]?.outcomes).toHaveLength(2)

  const missing = savedVariablesPath(game, realAccounts[1], 'BGLite.lua')
  const exported = joinPath(state.outputDir(biaoge), `${realAccounts[1]}.lua`)
  const previous = fs.getText(exported)
  await fs.remove(missing)
  const partial = await state.sync('manual')
  expect(partial?.outcomes[0].report?.failed).toMatchObject([
    { id: realAccounts[1], reason: 'missing-source' },
  ])
  expect(fs.getText(exported)).toBe(previous)

  fs.setFile(missing, 'BiaoGe = {}')
  const cleared = await state.sync('manual')
  expect(cleared?.outcomes[0].report?.removed).toContain(`${realAccounts[1]}.lua`)
  expect(fs.getText(exported)).toBeUndefined()
})

it('uses the current game directory and picks up new saves before a manual sync', async () => {
  const game = createGame(fs, {
    root: 'C:\\Forever',
    flavor: '_forever_',
    product: 'wowf',
    version: '1.60.1.70399',
  })
  const id = '300000001#1'
  fs.setFile(joinPath(game, 'Interface', 'AddOns', 'BGNext', 'BGNext.toc'), '')
  fs.setFile(
    savedVariablesPath(game, id, 'BGNext.lua'),
    'BiaoGe = { BGNext = { ownCharacters = {} } }',
  )

  const { useSync } = await import('../../src/composables/useSync')
  const { bgnext } = await import('../../src/profiles/bgnext')
  const state = useSync()
  await state.chooseGameDirectory(game)
  expect(await state.sync('manual')).toBeUndefined()
  fs.setFile(
    savedVariablesPath(game, id, 'BGNext.lua'),
    `BiaoGe = { BGNext = {
    ownCharacters = { forever = { [0] = {
      ["星光 微雨"] = { realmId = 0, player = "星光 微雨", level = 35 },
    } } },
  } }`,
  )
  const entry = await state.sync('manual')
  expect(entry?.gameDir).toBe(game)
  expect(entry?.outcomes.map(({ profile, report }) => [profile.id, report?.synced])).toEqual([
    [bgnext.id, [id]],
  ])
  expect(state.bgNextAccounts.value).toMatchObject([
    { id, hasData: true, characters: [{ name: '星光 微雨' }] },
  ])
  expect(fs.getText(joinPath(state.outputDir(bgnext), 'BGNextAccounts.toc'))).toContain(`${id}.lua`)
})

it('watches a known account before it has supported data and syncs the plugin that changed', async () => {
  const game = createGame(fs, { root: 'C:\\Automatic' })
  const id = '400000001#1'
  for (const addon of ['BagSync', 'Syndicator']) {
    fs.setFile(joinPath(game, 'Interface', 'AddOns', addon, `${addon}.toc`), '')
  }
  fs.setFile(
    savedVariablesPath(game, id, 'Syndicator.lua'),
    'SYNDICATOR_DATA = { Characters = {} }',
  )
  const { useSettings } = await import('../../src/composables/useSettings')
  const { useSync } = await import('../../src/composables/useSync')
  const { settings } = useSettings()
  const state = useSync()
  await state.chooseGameDirectory(game)
  settings.autoSync = true
  try {
    await vi.waitFor(() => expect(state.watchedAccounts.value).toBe(1), { timeout: 3000 })
    const source = savedVariablesPath(game, id, 'BagSync.lua')
    fs.setFile(source, 'BagSyncDB = { Region = { Star = { bag = { { "123;5" } } } } }')
    fs.touch(source)
    await vi.waitFor(() => {
      expect(state.lastActivity.value?.trigger).toBe('watch')
      expect(
        state.lastActivity.value?.outcomes.map(({ profile, report }) => [
          profile.id,
          report?.synced,
        ]),
      ).toEqual([['bagsync', [id]]])
    })
  } finally {
    settings.autoSync = false
  }
})
