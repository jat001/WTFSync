import { computed, ref, shallowRef, watch } from 'vue'

import { isValidAccountName, scanAccounts, type AccountInfo } from '../core/accounts'
import {
  createSyncQueue,
  outputDirOf,
  readExistingOutput,
  runSync,
  type SyncReport,
  type SyncTask,
  type SyncTrigger,
} from '../core/engine'
import { errorMessage } from '../core/errors'
import { isDirectory } from '../core/fs'
import { basename, joinPath } from '../core/paths'
import type { AddonProfile } from '../core/profile'
import { tauriFs } from '../core/tauri-fs'
import { watchSources, type SourceWatch } from '../core/watcher'
import { addonDir, listFlavors, resolveGameDir, type Flavor } from '../core/wow'
import { allowFsDirectories } from '../lib/fs'
import { describeSyncError } from '../lib/sync-text'
import { isTauri } from '../lib/tauri'
import { profiles } from '../profiles'
import { bgnext } from '../profiles/bgnext'
import { bgNextSaveSource } from '../profiles/biaoge'
import { settingsReady, useSettings } from './useSettings'

/** What is known about one profile in the current game directory. */
export interface ProfileStatus {
  accounts: AccountInfo[]
  /** Whether the addon the output depends on is installed. */
  requiredAddonInstalled: boolean
  /** Whether the output directory exists. */
  outputExists: boolean
  /** Accounts contained in the current output, whoever generated it. */
  syncedAccounts: string[]
}

export interface ActivityEntry {
  id: number
  gameDir: string
  trigger: SyncTrigger
  at: number
  outcomes: SyncOutcome[]
}

export interface SyncOutcome {
  profile: AddonProfile
  report: SyncReport | null
  error: string | null
}

const MAX_ACTIVITY = 50
/** Settle time before re-creating watches after settings change. */
const REWATCH_DELAY_MS = 300

const fs = tauriFs
const { settings } = useSettings()

// Module-level singletons shared by every component (as in useModal.ts).
const flavors = ref<Flavor[]>([])
const scan = ref<{
  gameDir: string
  statuses: Record<string, ProfileStatus>
}>()
const scanning = ref(false)
const scanError = ref<string | null>(null)
const runningCount = ref(0)
const history = ref<ActivityEntry[]>([])
const sourceWatch = shallowRef<SourceWatch | null>(null)
const watchError = ref<string | null>(null)

const gameDir = computed(() =>
  settings.wowRoot && settings.flavor ? joinPath(settings.wowRoot, settings.flavor) : '',
)

const statuses = computed(() => (scan.value?.gameDir === gameDir.value ? scan.value.statuses : {}))
const bgNextAccounts = computed(() => statuses.value[bgnext.id]?.accounts ?? [])
const activity = computed(() => history.value.filter(({ gameDir: dir }) => dir === gameDir.value))

function syncAccounts(status: ProfileStatus): string[] {
  const found = new Map(status.accounts.map((account) => [account.id, account]))
  const accounts = new Set<string>()
  for (const { id, hasData, failure } of status.accounts) {
    if (hasData || (failure && failure.reason !== 'missing-source' && isValidAccountName(id)))
      accounts.add(id)
  }
  // Pass unreadable or missing previously synced sources back to the engine so
  // their last usable export survives. A confirmed empty source can be removed.
  for (const id of status.syncedAccounts) {
    const account = found.get(id)
    if (!account || account.failure) accounts.add(id)
  }
  return [...accounts].sort()
}

const tasks = computed<SyncTask[]>(() => {
  return profiles.flatMap((profile) => {
    const status = statuses.value[profile.id]
    if (!status?.requiredAddonInstalled) return []
    const accounts = syncAccounts(status)
    return accounts.length || status.syncedAccounts.length
      ? [{ gameDir: gameDir.value, profile, accounts }]
      : []
  })
})

const watchTarget = computed(() => {
  const accounts = new Set<string>()
  const sourceFiles = new Set<string>()
  for (const profile of profiles) {
    const status = statuses.value[profile.id]
    if (!status?.requiredAddonInstalled) continue
    for (const { id } of status.accounts) if (isValidAccountName(id)) accounts.add(id)
    for (const name of profile.sourceFiles) sourceFiles.add(name)
  }
  return {
    gameDir: gameDir.value,
    accounts: [...accounts].sort(),
    profile: { sourceFiles: [...sourceFiles].sort() },
  }
})

let nextActivityId = 1
const queue = createSyncQueue((task, trigger) => runSync(fs, task, trigger))

async function sync(
  trigger: SyncTrigger,
  changedFiles?: ReadonlySet<string>,
): Promise<ActivityEntry | undefined> {
  const dir = gameDir.value
  if (!isTauri || !dir) return
  if (trigger === 'manual' || trigger === 'watch') await refresh()
  if (dir !== gameDir.value || scanError.value || (trigger === 'watch' && !settings.autoSync))
    return
  const targets = tasks.value.filter(
    ({ profile }) =>
      !changedFiles || profile.sourceFiles.some((file) => changedFiles.has(file.toLowerCase())),
  )
  if (!targets.length) return

  runningCount.value++
  try {
    const outcomes = await Promise.all(
      targets.map(async (task): Promise<SyncOutcome> => {
        const { profile } = task
        try {
          return { profile, report: await queue(task, trigger), error: null }
        } catch (error) {
          return { profile, report: null, error: describeSyncError(error, profile) }
        }
      }),
    )
    const entry = { id: nextActivityId++, gameDir: dir, trigger, at: Date.now(), outcomes }
    history.value = [entry, ...history.value].slice(0, MAX_ACTIVITY)
    return entry
  } finally {
    runningCount.value--
    if (dir === gameDir.value) void refresh()
  }
}

async function loadStatus(dir: string, profile: AddonProfile): Promise<ProfileStatus> {
  const [accounts, requiredAddonInstalled, existing] = await Promise.all([
    scanAccounts(fs, dir, profile.id === bgnext.id ? bgNextSaveSource(dir) : profile),
    isDirectory(fs, addonDir(dir, profile.requiredAddon)),
    readExistingOutput(fs, dir, profile),
  ])
  return {
    accounts,
    requiredAddonInstalled,
    outputExists: existing !== null,
    syncedAccounts: existing ? (profile.syncedAccounts?.(existing) ?? []) : [],
  }
}

let refreshToken = 0
/** Re-read flavors, accounts and output status of the game directory. */
async function refresh(): Promise<void> {
  if (!isTauri) return
  const token = ++refreshToken
  scanning.value = true
  try {
    const dir = gameDir.value
    const nextFlavors = settings.wowRoot ? await listFlavors(fs, settings.wowRoot) : []
    const entries = dir
      ? await Promise.all(
          profiles.map(async (profile) => [profile.id, await loadStatus(dir, profile)] as const),
        )
      : []
    const next = Object.fromEntries(entries)
    if (token !== refreshToken || dir !== gameDir.value) return
    flavors.value = nextFlavors
    scan.value = { gameDir: dir, statuses: next }
    scanError.value = null
  } catch (error) {
    if (token === refreshToken) scanError.value = errorMessage(error)
  } finally {
    if (token === refreshToken) scanning.value = false
  }
}

let watchToken = 0
/** Re-create source watches for the current tasks. */
async function rewatch(): Promise<void> {
  const token = ++watchToken
  sourceWatch.value?.stop()
  sourceWatch.value = null
  watchError.value = null
  const target = watchTarget.value
  if (
    !isTauri ||
    !settings.autoSync ||
    !target.gameDir ||
    !target.accounts.length ||
    !target.profile.sourceFiles.length
  )
    return
  try {
    const handle = await watchSources(fs, [target], ({ gameDir: dir }, paths) => {
      if (settings.autoSync && dir === gameDir.value)
        void sync('watch', new Set(paths.map((file) => basename(file).toLowerCase())))
    })
    if (token === watchToken) {
      sourceWatch.value = handle
    } else {
      handle.stop()
    }
  } catch (error) {
    if (token === watchToken) watchError.value = errorMessage(error)
  }
}

/**
 * Use a directory picked by the user, either the WoW install root or one
 * flavor directory in it. Throws with a user-facing message when it is not
 * a WoW installation.
 */
async function chooseGameDirectory(path: string): Promise<void> {
  if (!isTauri) return
  const failed = await allowFsDirectories([path])
  if (failed.length > 0) throw new Error('无法访问所选目录')
  const { root, flavor } = await resolveGameDir(fs, path)
  if (root !== path && (await allowFsDirectories([root])).length > 0) {
    throw new Error('无法访问魔兽世界安装目录')
  }
  const found = await listFlavors(fs, root)
  if (found.length === 0) {
    throw new Error('所选目录中没有找到魔兽世界的游戏版本')
  }
  settings.wowRoot = root
  settings.flavor =
    flavor ?? found.find((f) => f.dir === settings.flavor)?.dir ?? found[0]?.dir ?? ''
}

let started = false
function start(): void {
  if (started) return
  started = true
  void (async () => {
    await settingsReady
    if (!isTauri) return
    watch(gameDir, () => void refresh())
    await refresh()
    // Catch up on saves made while the app was not running.
    if (settings.autoSync) await sync('startup')

    let timer: ReturnType<typeof setTimeout> | undefined
    watch(
      () => (settings.autoSync ? JSON.stringify(watchTarget.value) : ''),
      () => {
        clearTimeout(timer)
        timer = setTimeout(() => void rewatch(), REWATCH_DELAY_MS)
      },
    )
    await rewatch()
  })()
}

export function useSync() {
  start()

  const running = computed(() => runningCount.value > 0)
  const lastActivity = computed(() => activity.value[0] ?? null)
  const watchedAccounts = computed(() => sourceWatch.value?.watchedDirs.length ?? 0)

  function outputDir(profile: AddonProfile): string {
    return gameDir.value ? outputDirOf(gameDir.value, profile) : ''
  }

  return {
    profiles,
    gameDir,
    flavors,
    statuses,
    bgNextAccounts,
    scanning,
    scanError,
    running,
    activity,
    lastActivity,
    sourceWatch,
    watchedAccounts,
    watchError,
    chooseGameDirectory,
    refresh,
    sync,
    outputDir,
  }
}
