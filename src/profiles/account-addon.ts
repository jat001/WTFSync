import { isValidAccountName } from '../core/accounts'
import type { ExistingOutput, RenderInput, RenderOutput } from '../core/profile'
import { fillTemplate } from '../core/template'
import { toCrlf } from '../core/text'
import { parseTocFiles } from '../core/toc'

const extension = '.lua'

function accountFile(id: string): string {
  return id + extension
}

/** Shared file layout for generated addons with one Lua file per account. */
export function createAccountAddon(name: string, loader: string, tocTemplate: string) {
  const loaderFile = `${name}.lua`
  const tocFile = `${name}.toc`
  const loaderText = toCrlf(loader)

  function syncedAccounts(existing: ExistingOutput): string[] {
    const toc = existing.files.get(tocFile)
    return toc === undefined
      ? []
      : parseTocFiles(toc)
          .filter((file) => file !== loaderFile && file.endsWith(extension))
          .map((file) => file.slice(0, -extension.length))
          .filter(isValidAccountName)
  }

  function renderToc(accountFiles: readonly string[], interfaceVersion: number): string {
    const toc = fillTemplate(tocTemplate, { INTERFACE: String(interfaceVersion) })
    const lines = toc.split(/\r\n|\r|\n/)
    const loaderLine = lines.findIndex((line) => line.trim() === loaderFile)
    if (loaderLine < 0) throw new Error('toc template does not list the loader')
    return [...lines.slice(0, loaderLine + 1), '', ...accountFiles].join('\r\n')
  }

  function render({ accounts, failed, existing, client }: RenderInput<string>): RenderOutput {
    const files = accounts.map(({ id, data }) => ({ name: accountFile(id), text: data }))
    // An account that failed this time keeps its previous file and entry.
    const kept = failed.filter((id) => existing.files.has(accountFile(id)))
    const listed = [...accounts.map(({ id }) => id), ...kept].sort()
    files.push(
      { name: loaderFile, text: loaderText },
      { name: tocFile, text: renderToc(listed.map(accountFile), client.interfaceVersion) },
    )
    // Only files the previous toc listed are ours to delete.
    const remove = syncedAccounts(existing)
      .filter((id) => !listed.includes(id))
      .map(accountFile)
    return { files, remove }
  }

  return { syncedAccounts, renderToc, render }
}
