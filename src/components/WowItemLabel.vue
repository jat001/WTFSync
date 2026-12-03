<script setup lang="ts">
import { computed } from 'vue'
import { itemQuality, type ItemCatalog } from '../lib/item-catalog'
import { itemQualityColor, lightItemQualityColor } from '../lib/item-colors'
import type { InventoryItem } from '../profiles/syndicator/inventory'
import LocalItemDetails from './LocalItemDetails.vue'

const { name, item, catalog } = defineProps<{
  name: string
  item?: InventoryItem
  catalog?: ItemCatalog
  equipped?: readonly InventoryItem[]
}>()
const quality = computed(() => item && itemQuality(catalog, item))
const popup = {
  content:
    'h-auto max-h-[70vh] w-72 max-w-[calc(100vw-24px)] items-start overflow-y-auto rounded-lg bg-slate-900 p-3 text-slate-100',
}
</script>

<template>
  <UTooltip v-if="item" :content="{ side: 'right', collisionPadding: 12 }" :ui="popup">
    <template #content>
      <div>
        <LocalItemDetails :item="item" :catalog="catalog" :equipped="equipped" heading />
        <p
          v-if="item.id && !catalog?.tables.ItemSparse?.[item.id]"
          class="mt-1 text-xs text-slate-400"
        >
          物品编号 {{ item.id }}
        </p>
      </div>
    </template>
    <span
      tabindex="0"
      class="cursor-help rounded wrap-break-word text-(--item-light) select-text focus-visible:outline-primary dark:text-(--item-dark)"
      :style="{
        '--item-light': lightItemQualityColor(quality),
        '--item-dark':
          quality === undefined || quality === 1
            ? 'var(--ui-text-highlighted)'
            : itemQualityColor(quality),
      }"
      >{{ name }}</span
    >
  </UTooltip>
  <span v-else class="wrap-break-word text-highlighted select-text">{{ name }}</span>
</template>
