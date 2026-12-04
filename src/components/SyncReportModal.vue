<script setup lang="ts">
import { computed } from 'vue'

import { useModal } from '../composables/useModal'
import { useSync } from '../composables/useSync'
import { failureLabels, summarizeActivity, summarizeReport, triggerLabels } from '../lib/sync-text'
import { formatTime } from '../lib/time'

const { closeModal, reportId } = useModal()
const { activity, lastActivity } = useSync()
const entry = computed(
  () => activity.value.find(({ id }) => id === reportId.value) ?? lastActivity.value,
)
const outcomes = computed(() =>
  (entry.value?.outcomes ?? []).map(({ profile, report, error }) => ({
    profile,
    report,
    error,
    groups: report
      ? [
          { label: '已写入', files: report.written },
          { label: '已删除', files: report.removed },
          { label: '无变化', files: report.unchanged },
        ].filter(({ files }) => files.length)
      : [],
  })),
)
</script>

<template>
  <div>
    <UEmpty v-if="!entry" icon="i-lucide-history" title="暂无同步记录" size="sm" />
    <template v-else>
      <p class="text-sm font-medium text-highlighted">
        {{ triggerLabels[entry.trigger] }} · {{ formatTime(entry.at) }}
      </p>
      <p class="mt-0.5 text-xs text-muted">{{ summarizeActivity(entry) }}</p>
      <div class="mt-4 space-y-3">
        <UCard
          v-for="{ profile, report, error, groups } in outcomes"
          :key="profile.id"
          :ui="{ body: 'space-y-2 p-3 sm:p-3' }"
        >
          <h3 class="text-sm font-medium text-highlighted">{{ profile.requiredAddon }}</h3>
          <p v-if="error" class="text-xs text-error">{{ error }}</p>
          <p v-else-if="report" class="text-xs text-muted">{{ summarizeReport(report) }}</p>
          <ul v-if="report?.failed.length" class="space-y-1">
            <li v-for="failure in report.failed" :key="failure.id" class="text-xs text-warning">
              {{ failure.id }} · {{ failureLabels[failure.reason] }}
              <p class="wrap-break-word text-muted select-text">{{ failure.detail }}</p>
            </li>
          </ul>
          <details v-for="group in groups" :key="group.label" class="text-xs">
            <summary class="cursor-pointer text-highlighted">
              {{ group.label }}（{{ group.files.length }}）
            </summary>
            <ul class="mt-1 space-y-1 pl-3 text-muted select-text">
              <li v-for="file in group.files" :key="file" class="wrap-break-word">{{ file }}</li>
            </ul>
          </details>
        </UCard>
      </div>
    </template>
    <div class="mt-5 flex justify-end">
      <UButton label="关闭" color="neutral" variant="ghost" size="sm" @click="closeModal" />
    </div>
  </div>
</template>
