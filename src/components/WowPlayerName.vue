<script setup lang="ts">
import { computed } from 'vue'
import { wowClasses } from '../lib/wow-classes'

const { name, classFile } = defineProps<{ name: string; classFile?: string }>()
const playerClass = computed(() => wowClasses[classFile?.toUpperCase() ?? ''])
</script>

<template>
  <span
    class="text-(--player-light) dark:text-(--player-dark)"
    :style="{
      '--player-light': playerClass?.lightColor ?? 'inherit',
      '--player-dark': playerClass?.color ?? 'inherit',
    }"
    >{{ name }}</span
  >
</template>
