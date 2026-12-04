<script setup lang="ts">
import { failureLabels } from '../lib/sync-text'
import { formatTime } from '../lib/time'
import { characterDataLabels, type WorkbenchAccount } from '../lib/workbench'
import WowPlayerName from './WowPlayerName.vue'

defineProps<{ account: WorkbenchAccount }>()
</script>

<template>
  <UCard :ui="{ header: 'px-4 py-3 sm:px-4', body: 'p-0 sm:p-0' }">
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div class="flex min-w-0 items-center gap-2.5">
          <UIcon name="i-lucide-users-round" class="size-4 shrink-0 text-muted" />
          <h3 class="truncate text-sm font-semibold text-highlighted select-text">
            {{ account.id }}
          </h3>
          <span class="shrink-0 text-xs text-muted">{{ account.characters.length }} 个角色</span>
        </div>
        <span v-if="account.modifiedAt !== null" class="text-xs text-muted">
          存档更新于 {{ formatTime(account.modifiedAt) }}
        </span>
      </div>
    </template>

    <ul v-if="account.characters.length" class="divide-y divide-default">
      <li
        v-for="character in account.characters"
        :key="character.key"
        class="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(9rem,1fr)_minmax(0,2fr)] sm:items-center"
      >
        <div class="min-w-0">
          <WowPlayerName
            class="text-sm font-semibold wrap-break-word select-text"
            :name="character.name"
            :class-file="character.classFile"
          />
          <p
            v-if="character.realm || character.level !== undefined"
            class="mt-0.5 text-xs text-muted"
          >
            {{
              [character.realm, character.level === undefined ? '' : `${character.level} 级`]
                .filter(Boolean)
                .join(' · ')
            }}
          </p>
        </div>
        <ul class="space-y-1">
          <li
            v-for="source in character.sources"
            :key="source.addon"
            class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs"
          >
            <UBadge :label="source.addon" color="neutral" variant="soft" size="sm" />
            <span class="text-muted">{{
              source.data.map((kind) => characterDataLabels[kind]).join(' · ') || '角色资料'
            }}</span>
          </li>
        </ul>
      </li>
    </ul>
    <div
      v-if="account.accountSources.length"
      class="flex flex-wrap items-baseline gap-2 px-4 py-3 text-xs text-muted"
      :class="account.characters.length ? 'border-t border-default' : ''"
    >
      <span>账号快照</span>
      <UBadge
        v-for="addon in account.accountSources"
        :key="addon"
        :label="addon"
        color="neutral"
        variant="soft"
        size="sm"
      />
    </div>

    <ul v-if="account.failures.length" class="space-y-1 border-t border-default px-4 py-3">
      <li
        v-for="{ addon, failure } in account.failures"
        :key="addon"
        class="flex items-start gap-2 text-xs text-warning"
        :title="failure.detail"
      >
        <UIcon name="i-lucide-circle-alert" class="mt-0.5 size-3.5 shrink-0" />
        <span>{{ addon }} · {{ failureLabels[failure.reason] }}</span>
      </li>
    </ul>
  </UCard>
</template>
