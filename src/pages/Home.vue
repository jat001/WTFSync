<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import AppSelect from '../components/AppSelect.vue'
import WorkbenchAccount from '../components/WorkbenchAccount.vue'
import { useGameDirectoryPicker } from '../composables/useGameDirectoryPicker'
import { useModal } from '../composables/useModal'
import { useSettings } from '../composables/useSettings'
import { useSync } from '../composables/useSync'
import { addonDir } from '../core/wow'
import { openDirectory } from '../lib/open'
import { activityState, summarizeActivity, triggerLabels } from '../lib/sync-text'
import { isTauri } from '../lib/tauri'
import { formatTime } from '../lib/time'
import { gameVersionItems } from '../lib/wow-flavors'
import { buildWorkbenchAccounts } from '../lib/workbench'
import { launcherName } from '../profiles/account-addon'

const toast = useToast()
const { settings } = useSettings()
const { openModal } = useModal()
const { pickGameDirectory } = useGameDirectoryPicker()
const {
  profiles,
  gameDir,
  flavors,
  statuses,
  scanning,
  scanError,
  running,
  activity,
  watchedAccounts,
  watchError,
  refresh,
  sync,
} = useSync()

const flavorItems = computed(() => gameVersionItems(flavors.value))
const sources = computed(() =>
  profiles.flatMap((profile) => {
    const status = statuses.value[profile.id]
    if (!status) return []
    const readable = status.accounts.filter(({ hasData }) => hasData)
    if (
      !status.requiredAddonInstalled &&
      !readable.length &&
      !status.outputExists &&
      !status.accounts.some(
        ({ failure }) =>
          failure && failure.reason !== 'missing-source' && failure.reason !== 'invalid-name',
      )
    )
      return []
    return [
      {
        id: profile.id,
        addon: profile.requiredAddon,
        accounts: readable.length,
        installed: status.requiredAddonInstalled,
        synced: readable.filter(({ id }) => status.syncedAccounts.includes(id)).length,
      },
    ]
  }),
)
const hasOutput = computed(() =>
  Object.values(statuses.value).some(({ outputExists }) => outputExists),
)
const accounts = computed(() =>
  buildWorkbenchAccounts(profiles, statuses.value, settings.flavor === '_forever_'),
)
const characterCount = computed(() =>
  accounts.value.reduce((total, account) => total + account.characters.length, 0),
)
const search = ref('')
watch(gameDir, () => {
  search.value = ''
})
const visibleAccounts = computed(() => {
  const query = search.value.trim().toLowerCase()
  if (!query) return accounts.value
  return accounts.value.flatMap((account) => {
    if (account.id.toLowerCase().includes(query)) return [account]
    const characters = account.characters.filter(({ name, realm, sources }) =>
      [name, realm, ...sources.map(({ addon }) => addon)].some((value) =>
        value.toLowerCase().includes(query),
      ),
    )
    return characters.length ? [{ ...account, characters }] : []
  })
})
const recent = computed(() => activity.value.slice(0, 6))
const stateIcon = {
  success: 'i-lucide-circle-check',
  partial: 'i-lucide-triangle-alert',
  failed: 'i-lucide-circle-x',
} as const
const stateColor = {
  success: 'text-success',
  partial: 'text-warning',
  failed: 'text-error',
} as const

async function onSync() {
  const entry = await sync('manual')
  if (!entry) {
    if (!scanError.value)
      toast.add({ title: '暂无可同步存档', icon: 'i-lucide-info', color: 'neutral' })
    return
  }
  const state = activityState(entry)
  toast.add({
    title: state === 'failed' ? '同步失败' : state === 'partial' ? '部分同步失败' : '同步完成',
    description: summarizeActivity(entry),
    icon: stateIcon[state],
    color: state === 'failed' ? 'error' : state === 'partial' ? 'warning' : 'success',
    actions: [
      {
        label: '查看详情',
        color: 'neutral',
        variant: 'outline',
        onClick: () => openModal('sync-report', entry.id),
      },
    ],
  })
}

async function openOutput() {
  try {
    await openDirectory(addonDir(gameDir.value, launcherName))
  } catch {
    toast.add({ title: '无法打开同步模块目录', color: 'error', icon: 'i-lucide-circle-alert' })
  }
}
</script>

<template>
  <div class="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h1 class="text-lg font-semibold text-highlighted">工作台</h1>
        <p class="mt-0.5 truncate text-xs text-muted select-text" :title="gameDir">
          {{ gameDir || '尚未设置游戏目录' }}
        </p>
      </div>
      <div v-if="gameDir" class="flex flex-wrap items-center gap-2">
        <AppSelect v-model="settings.flavor" :items="flavorItems" aria-label="游戏版本" />
        <UTooltip text="重新读取存档">
          <UButton
            icon="i-lucide-rotate-cw"
            color="neutral"
            variant="outline"
            size="sm"
            aria-label="重新读取存档"
            :loading="scanning"
            @click="refresh"
          />
        </UTooltip>
        <UTooltip v-if="hasOutput" text="打开同步模块目录">
          <UButton
            icon="i-lucide-folder-open"
            color="neutral"
            variant="outline"
            size="sm"
            aria-label="打开同步模块目录"
            @click="openOutput"
          />
        </UTooltip>
        <UButton
          label="立即同步"
          icon="i-lucide-refresh-cw"
          size="sm"
          :loading="running"
          :disabled="!isTauri || scanning || running"
          @click="onSync"
        />
      </div>
    </header>

    <UCard v-if="!gameDir">
      <UEmpty
        title="尚未设置游戏目录"
        icon="i-lucide-folder-search"
        description="选择魔兽世界安装目录或其中的游戏版本目录。"
        :actions="[{ label: '选择目录', icon: 'i-lucide-folder-open', onClick: pickGameDirectory }]"
      />
    </UCard>

    <template v-else>
      <UAlert
        v-if="scanError"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-x"
        title="读取游戏目录失败"
        :description="scanError"
      />
      <UAlert
        v-if="watchError"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        title="无法监听存档变化"
        :description="watchError"
      />

      <section class="space-y-2" aria-labelledby="sync-sources">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="sync-sources" class="text-sm font-semibold text-highlighted">同步来源</h2>
          <p class="flex items-center gap-1.5 text-xs text-muted">
            <UIcon :name="settings.autoSync ? 'i-lucide-radar' : 'i-lucide-pause'" class="size-4" />
            {{
              settings.autoSync
                ? watchedAccounts
                  ? `自动同步 · 监听 ${watchedAccounts} 个账号`
                  : '自动同步已开启'
                : '自动同步已关闭'
            }}
          </p>
        </div>
        <div
          v-if="sources.length"
          class="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-2"
        >
          <UCard
            v-for="source in sources"
            :key="source.id"
            variant="soft"
            :ui="{ body: 'p-3 sm:p-3' }"
          >
            <p class="text-sm font-semibold text-highlighted">{{ source.addon }}</p>
            <p class="mt-1 text-xs text-muted">
              {{ source.accounts ? `${source.accounts} 个账号有存档` : '暂无可同步存档' }}
            </p>
            <p v-if="!source.installed" class="mt-1 text-xs text-warning">插件未安装</p>
            <p v-else-if="source.synced" class="mt-1 text-xs text-success">
              已同步 {{ source.synced }} 个账号
            </p>
          </UCard>
        </div>
        <UCard v-else-if="!scanError" variant="soft" :ui="{ body: 'p-3 sm:p-3' }">
          <p class="text-xs text-muted">
            {{ scanning ? '正在读取插件存档…' : '当前游戏版本暂未找到受支持的插件或存档。' }}
          </p>
        </UCard>
      </section>

      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <section class="min-w-0 space-y-2" aria-labelledby="sync-characters">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-baseline gap-2">
              <h2 id="sync-characters" class="text-sm font-semibold text-highlighted">
                账号与角色
              </h2>
              <span v-if="accounts.length" class="text-xs text-muted"
                >{{ accounts.length }} 个账号 · {{ characterCount }} 个角色</span
              >
            </div>
            <UInput
              v-if="characterCount > 1 || search"
              v-model="search"
              type="search"
              size="sm"
              icon="i-lucide-search"
              placeholder="搜索角色、账号或插件"
              aria-label="搜索角色、账号或插件"
              class="w-full sm:w-auto"
            />
          </div>
          <WorkbenchAccount
            v-for="account in visibleAccounts"
            :key="account.id"
            :account="account"
          />
          <UCard v-if="!visibleAccounts.length && !scanError">
            <UEmpty
              size="sm"
              icon="i-lucide-users-round"
              :title="
                scanning
                  ? '正在读取账号…'
                  : search
                    ? '没有匹配的角色或账号'
                    : '暂无已读取的角色存档'
              "
              :description="
                search || scanning
                  ? undefined
                  : '登录角色并保存插件存档后，可以在这里查看各角色的数据来源。'
              "
            />
          </UCard>
        </section>

        <section class="min-w-0 space-y-2" aria-labelledby="sync-recent">
          <h2 id="sync-recent" class="text-sm font-semibold text-highlighted">同步记录</h2>
          <UCard :ui="{ body: 'p-0 sm:p-0' }">
            <ul v-if="recent.length" class="divide-y divide-default">
              <li v-for="entry in recent" :key="entry.id">
                <button
                  type="button"
                  class="flex w-full items-start gap-2.5 px-3 py-3 text-left hover:bg-elevated focus-visible:outline-primary"
                  @click="openModal('sync-report', entry.id)"
                >
                  <UIcon
                    :name="stateIcon[activityState(entry)]"
                    :class="stateColor[activityState(entry)]"
                    class="mt-0.5 size-4 shrink-0"
                  />
                  <span class="min-w-0 flex-1">
                    <span class="block text-xs font-medium text-highlighted"
                      >{{ triggerLabels[entry.trigger] }} · {{ formatTime(entry.at) }}</span
                    >
                    <span class="mt-0.5 block text-xs text-muted">{{
                      summarizeActivity(entry)
                    }}</span>
                  </span>
                  <UIcon name="i-lucide-chevron-right" class="mt-0.5 size-4 shrink-0 text-dimmed" />
                </button>
              </li>
            </ul>
            <p v-else class="px-3 py-4 text-xs text-muted">暂无同步记录</p>
          </UCard>
        </section>
      </div>
    </template>
  </div>
</template>
