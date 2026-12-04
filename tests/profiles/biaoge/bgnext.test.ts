import { describe, expect, it } from 'vite-plus/test'

import { scanAccounts } from '../../../src/core/accounts'
import { outputDirOf, runSync } from '../../../src/core/engine'
import { TEMP_SUFFIX } from '../../../src/core/fs'
import { valueOf } from '../../../src/core/lua/ast'
import { parseSavedVariables } from '../../../src/core/lua/parser'
import { joinPath } from '../../../src/core/paths'
import { watchSources } from '../../../src/core/watcher'
import { addonDir } from '../../../src/core/wow'
import { itemLinkFields } from '../../../src/lib/wow-item-link'
import { bgnext } from '../../../src/profiles/bgnext'
import {
  BGLITE_SAVE_FILE,
  BGNEXT_SAVE_FILE,
  bgNextSaveSource,
  biaogeSaveFiles,
  loadBiaoGeBills,
  loadBiaoGeOverview,
} from '../../../src/profiles/biaoge'
import {
  archiveCurrentBill,
  emptyBillHistory,
  recordBillSnapshots,
} from '../../../src/profiles/biaoge/bill-history'
import {
  BiaoGeSaveChangedError,
  deleteBiaoGeCharacter,
} from '../../../src/profiles/biaoge/delete-character'
import { createGame, savedVariablesPath } from '../../helpers/game'
import { MemoryFileSystem } from '../../helpers/memory-fs'

const gameDir = 'C:\\Games\\World of Warcraft\\_forever_'
const account = '123456#1'
const bgNextPath = savedVariablesPath(gameDir, account, BGNEXT_SAVE_FILE)
const bgLitePath = savedVariablesPath(gameDir, account, BGLITE_SAVE_FILE)
const bgNextCore = joinPath(addonDir(gameDir, 'BGNext'), 'Core', 'BGNext')
const save = `BiaoGe = {
  realmName = { [0] = "测试服务器" },
  playerInfo = { [0] = { ["星光 微雨"] = { level = 1 } } },
  BGNext = {
    ownCharacters = {
      forever = {
        [0] = { ["星光 微雨"] = {
          class = "PALADIN", money = 34567, level = 35, itemLevel = 32.5,
          equipment = { [16] = { link = "|cnIQ3:|Hitem:123:17:19::::|h[测试武器]|h|r", itemLevel = 40 } },
          raidStates = { BDforever = { progress = 3, total = 8, resetsAt = 1900000000 } },
          currencies = { undermineReal = 0, honorPoints = { quantity = 20 } },
          activityStates = { bootyBayWeekly = { status = "incomplete", resetsAt = 1900000000 } },
          professionCooldowns = { transmute = { endsAt = 1900000100 } },
          professions = {
            [2] = { name = "剥皮" },
            [1] = { name = "采矿", skill = 33, maxSkill = 75 },
          },
          secondarySkills = { cooking = { skill = 50, maxSkill = 100 } },
        } },
        [1] = { ["星光 微雨"] = { level = 12 } },
      },
      titan = { [0] = { ["星光 微雨"] = { level = 80 } } },
    },
    roleOverviewCharacterOrder = {
      forever = { [1] = { realmId = 0, player = "星光 微雨" }, [2] = { realmId = 1, player = "星光 微雨" } },
    },
  },
}`

describe('BGNext SavedVariables', () => {
  it('generates a separate BGNext addon and keeps the previous export when an account fails', async () => {
    const fs = new MemoryFileSystem()
    const game = createGame(fs, { flavor: '_forever_', product: 'wowf', version: '1.60.1.70399' })
    const nativeAddon = joinPath(addonDir(game, 'BGNext'), 'BGNext.toc')
    const first = savedVariablesPath(game, account, BGNEXT_SAVE_FILE)
    const secondAccount = '123456#2'
    const second = savedVariablesPath(game, secondAccount, BGNEXT_SAVE_FILE)
    fs.setFile(nativeAddon, '## SavedVariables: BiaoGe')
    fs.setFile(first, save)
    fs.setFile(
      second,
      'BiaoGe = { BGNext = { ownCharacters = { forever = { [0] = { ["星雨 青鸟"] = { player = "星雨 青鸟", realmId = 0, level = 35 } } } } } }',
    )

    const dir = outputDirOf(game, bgnext)
    const output = (name: string) => joinPath(dir, name)
    const task = { gameDir: game, profile: bgnext, accounts: [account, secondAccount] }
    const firstRun = await runSync(fs, task, 'manual')
    expect(firstRun.synced).toEqual([account, secondAccount])
    expect(fs.getText(output('BGNextAccounts.toc'))).toContain('## RequiredDeps: WTFSyncAccounts')
    expect(fs.getText(output('BGNextAccounts.toc'))).toContain('## LoadOnDemand: 1')
    expect(fs.getText(output('BGNextAccounts.toc'))).toContain('## Interface: 16001')
    expect(fs.getText(output('BGNextAccounts.toc'))).not.toContain('SavedVariables')
    expect(fs.getText(output(`${account}.lua`))).toContain('id = "123456#1", families = {')
    expect(fs.getText(output(`${account}.lua`))).toContain('money = 34567')
    expect(fs.getText(output(`${account}.lua`))).not.toContain('roleOverviewCharacterOrder')
    const previous = fs.getText(output(`${secondAccount}.lua`))

    fs.setFile(second, 'BiaoGe = { BGNext = {')
    fs.setFile(output('unrelated.lua'), '-- keep')
    const retry = { retries: 0 }
    const partial = await runSync(fs, task, 'watch', { retry })
    expect(partial.failed).toMatchObject([{ id: secondAccount, reason: 'incomplete-source' }])
    expect(fs.getText(output(`${secondAccount}.lua`))).toBe(previous)
    expect(fs.getText(output('BGNextAccounts.toc'))).toContain(`${secondAccount}.lua`)

    const removed = await runSync(fs, { ...task, accounts: [account] }, 'manual')
    expect(removed.removed).toEqual([`${secondAccount}.lua`])
    expect(fs.getText(output('unrelated.lua'))).toBe('-- keep')
    expect(fs.getText(first)).toBe(save)
    expect(fs.getText(second)).toBe('BiaoGe = { BGNext = {')
    expect(fs.getText(nativeAddon)).toBe('## SavedVariables: BiaoGe')
  })

  it('reads native snapshots for Forever, including realm zero and copper balances', async () => {
    const fs = new MemoryFileSystem()
    fs.setFile(
      joinPath(bgNextCore, 'OwnCharactersCatalog.lua'),
      `local CATALOG = {
      forever = { raidColumns = { raid("BDforever", 3052, "测试简称", "测试角色总览副本") } },
    }`,
    )
    fs.setFile(bgNextPath, save)
    const accounts = await scanAccounts(fs, gameDir, bgNextSaveSource(gameDir))
    expect(accounts).toMatchObject([
      { id: account, failure: null, characters: [{ level: 35 }, { level: 12 }] },
    ])
    const { characters } = await loadBiaoGeOverview(fs, gameDir, account, BGNEXT_SAVE_FILE)
    expect(characters[0]).toMatchObject({
      name: '星光 微雨',
      realmId: 0,
      realm: '测试服务器',
      account,
      level: 35,
      itemLevel: 32.5,
      gold: 3.4567,
      equipment: [{ name: '测试武器', level: 40, quality: 3 }],
      raids: [{ name: '测试角色总览副本', progress: '3 / 8', resetAt: 1_900_000_000_000 }],
      currencies: [{ count: 0 }, { count: 20 }],
      quests: [{ name: '藏宝海湾周常', unfinished: true }],
      professions: [{ name: '炼金转化', resetAt: 1_900_000_100_000 }],
      primaryProfessions: [
        { name: '采矿', progress: '33 / 75' },
        { name: '剥皮', progress: undefined },
      ],
      secondarySkills: [{ name: '烹饪', progress: '50 / 100' }],
    })
    expect(characters[1].primaryProfessions).toBeUndefined()
    expect(itemLinkFields(characters[0].equipment[0].link)).toMatchObject({
      id: 123,
      enchant: 17,
      gems: [19],
      quality: 3,
    })
  })

  it('joins Forever rulesets by both names in the same account', async () => {
    const fs = new MemoryFileSystem()
    fs.setFile(
      bgNextPath,
      `BiaoGe = {
      realmName = { [0] = "PvP" },
      BGNext = { ownCharacters = { forever = { [0] = {
        ["星光 微雨"] = {}, ["星光 流火"] = {}, ["晨曦 青山"] = {},
        ["青鸟 春风"] = { realmName = "专家模式" }, ["远山 飞羽"] = {},
      } } } },
    }`,
    )
    fs.setFile(
      savedVariablesPath(gameDir, account, 'Syndicator.lua'),
      `SYNDICATOR_DATA = {
      Characters = {
        ["星光 微雨-RP"] = { details = { character = "星光-微雨", realm = "RP" } },
        ["晨曦 青山-RP"] = { details = { character = "晨曦 青山", realm = "RP" } },
        ["晨曦 青山-PvP"] = { details = { character = "晨曦 青山", realm = "PvP" } },
        ["青鸟 春风-PvE"] = { details = { character = "青鸟 春风", realm = "PvE" } },
        ["远山 飞羽-PvE"] = { details = { character = "远山 飞羽", realm = "PvE" } },
      },
    }`,
    )
    fs.setFile(
      savedVariablesPath(gameDir, '123456#2', 'Syndicator.lua'),
      `SYNDICATOR_DATA = {
      Characters = { ["星光 流火-PvP"] = { details = { character = "星光 流火", realm = "PvP" } } },
    }`,
    )
    const { characters } = await loadBiaoGeOverview(fs, gameDir, account, BGNEXT_SAVE_FILE)
    expect(characters.map(({ name, realmId, ruleset }) => [name, realmId, ruleset])).toEqual([
      ['星光 微雨', 0, 'RP'],
      ['星光 流火', 0, undefined],
      ['晨曦 青山', 0, undefined],
      ['青鸟 春风', 0, 'HC'],
      ['远山 飞羽', 0, 'PvE'],
    ])
    expect(fs.log).toEqual([])
  })

  it('archives Forever bills independently of BGLite and watches both save files', async () => {
    const fs = new MemoryFileSystem()
    const raidSource = joinPath(bgNextCore, 'ForeverRaids.lua')
    const raids = `BG.ForeverRaids = {
      { id = "UBRSforever", mapID = 229, name = L["测试账单副本"],
        bosses = { L["测试首领"], L["第二"], L["第三"], L["第四"], L["第五"], L["第六"], L["第七"], L["第八"], L["第九"] },
      },
    }`
    fs.setFile(raidSource, raids)
    const billSave = `BiaoGe = { UBRSforever = {
      boss1 = { zhuangbei1 = "|cnIQ4:|Hitem:125|h[测试装备]|h|r", maijia1 = "测试买家", class1 = "WARRIOR", itemLevel1 = 65, jine1 = "120" },
      boss11 = { zhuangbei1 = "迟到", jine1 = 30 },
      boss12 = { zhuangbei1 = "补贴", jine1 = 50 },
      boss13 = { jine4 = 10 },
    } }`
    fs.setFile(bgNextPath, billSave)
    fs.setFile(bgLitePath, billSave)
    const next = await loadBiaoGeBills(fs, gameDir, account, BGNEXT_SAVE_FILE)
    const lite = await loadBiaoGeBills(fs, gameDir, account)
    const bill = next.bills[0]
    expect(bill).toMatchObject({
      name: '测试账单副本',
      addon: 'BGNext',
      income: 150,
      expense: 50,
      net: 100,
      wage: 10,
      groups: [{ name: '测试首领' }, { kind: 'fine' }, { kind: 'expense' }],
    })
    expect(lite.bills[0].name).toBe('UBRSforever')
    expect(lite.bills[0].groups.every(({ kind }) => kind === 'other')).toBe(true)
    expect(lite.bills[0].id).not.toBe(bill.id)
    fs.setFile(raidSource, raids.replace('测试账单副本', '更新后的副本'))
    const updated = await loadBiaoGeBills(fs, gameDir, account, BGNEXT_SAVE_FILE)
    expect(updated.bills[0].name).toBe('更新后的副本')
    const pending = recordBillSnapshots(emptyBillHistory, [next, lite], 100)
    const manual = archiveCurrentBill(pending, bill)
    expect(Object.values(manual.archived)[0].groups[0].lines[0]).toMatchObject({
      itemLink: '|cnIQ4:|Hitem:125|h[测试装备]|h|r',
      itemLevel: 65,
      buyerClass: 'WARRIOR',
    })
    const changed: string[] = []
    const watcher = await watchSources(
      fs,
      [{ gameDir, accounts: [account], profile: { sourceFiles: biaogeSaveFiles } }],
      (_, paths) => changed.push(...paths),
    )
    fs.setFile(
      bgNextPath,
      'BiaoGe = { clearBiaoGeMoney = { UBRSforever = { time = 1900000000 } } }',
    )
    fs.touch(bgNextPath, bgLitePath, `${bgNextPath}.bak`)
    watcher.stop()
    expect(changed).toEqual([bgNextPath, bgLitePath])
    const clear = await loadBiaoGeBills(fs, gameDir, account, BGNEXT_SAVE_FILE)
    const history = recordBillSnapshots(manual, [clear], 200)
    expect(Object.keys(history.pending)).toEqual([lite.bills[0].id])
    expect(Object.values(history.archived)).toEqual(Object.values(manual.archived))
  })

  it('backs up only BGNext and deletes the selected family, realm and name from its overview', async () => {
    const fs = new MemoryFileSystem()
    fs.setFile(bgNextPath, save)
    fs.setFile(bgLitePath, save)
    const {
      characters: [character],
    } = await loadBiaoGeOverview(fs, gameDir, account, BGNEXT_SAVE_FILE)
    const original = fs.getBytes(bgNextPath)
    const backup = await deleteBiaoGeCharacter(fs, gameDir, character)
    expect(backup).toContain('BGNext.lua.wtfsync-backup-')
    expect(fs.getBytes(backup!)).toEqual(original)
    expect(fs.getBytes(bgLitePath)).toEqual(original)
    const { characters } = await loadBiaoGeOverview(fs, gameDir, account, BGNEXT_SAVE_FILE)
    expect(characters.map(({ realmId }) => realmId)).toEqual([1])
    const root = parseSavedVariables(fs.getBytes(bgNextPath)!).globals.get('BiaoGe')
    const bgNext = valueOf(root, 'BGNext')
    const order = valueOf(valueOf(bgNext, 'roleOverviewCharacterOrder'), 'forever')
    expect(valueOf(valueOf(order, 1), 'realmId')).toMatchObject({ value: 1 })
    expect(valueOf(order, 2)).toBeUndefined()
    expect(valueOf(valueOf(bgNext, 'ownCharacters'), 'titan')).toBeDefined()
    expect(valueOf(root, 'playerInfo')).toBeDefined()
  })

  it('preserves a concurrent BGNext save', async () => {
    const fs = new MemoryFileSystem()
    fs.setFile(bgNextPath, save)
    const updated = `${save}\n-- newer save`
    const writeFile = fs.writeFile.bind(fs)
    fs.writeFile = async (name, bytes) => {
      await writeFile(name, bytes)
      if (name === bgNextPath + TEMP_SUFFIX) fs.setFile(bgNextPath, updated)
    }
    const target = { account, family: 'forever', realmId: 0, name: '星光 微雨' }
    await expect(deleteBiaoGeCharacter(fs, gameDir, target)).rejects.toBeInstanceOf(
      BiaoGeSaveChangedError,
    )
    expect(fs.getText(bgNextPath)).toBe(updated)
  })
})
