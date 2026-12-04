import { ref } from 'vue'

/**
 * Global modal types. Register a new key here when adding a modal.
 * Example: export type ModalKind = 'sync-report' | 'some-other'
 */
export type ModalKind = 'sync-report' | 'release-notes' | 'release-history'

// Module-level singleton: every useModal() call shares the same state.
const currentModal = ref<ModalKind | null>(null)
const reportId = ref<number>()

export function useModal() {
  function openModal(kind: ModalKind, id?: number) {
    reportId.value = id
    currentModal.value = kind
  }
  function closeModal() {
    currentModal.value = null
    reportId.value = undefined
  }
  return { currentModal, reportId, openModal, closeModal }
}
