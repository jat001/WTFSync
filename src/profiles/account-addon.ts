import bootstrapToc from '../../addons/WTFSyncAccounts/WTFSyncAccounts.toc?raw'
import bootstrapLua from '../../addons/WTFSyncAccounts/Bootstrap.lua?raw'
import bgLiteLua from '../../addons/WTFSyncAccounts/BGLite.lua?raw'
import bgNextLua from '../../addons/WTFSyncAccounts/BGNext.lua?raw'
import syndicatorLua from '../../addons/WTFSyncAccounts/Syndicator.lua?raw'
import bagSyncLua from '../../addons/WTFSyncAccounts/BagSync.lua?raw'
import payloadToc from '../../addons/WTFSyncAccounts/Payload.toc?raw'
import payloadLua from '../../addons/WTFSyncAccounts/Payload.lua?raw'
import { isValidAccountName } from '../core/accounts'
import type {
  ExistingOutput,
  RenderInput,
  RenderOutput,
  SupportingAddonOutput,
} from '../core/profile'
import { fillTemplate } from '../core/template'
import { toCrlf } from '../core/text'
import { parseTocFiles } from '../core/toc'
import type { ClientInfo } from '../core/wow'

const extension = '.lua'
export const launcherName = 'WTFSyncAccounts'
const payloads = {
  BiaoGeAccounts: 'BGLite',
  BGNextAccounts: 'BGNext',
  SyndicatorAccounts: 'Syndicator',
  BagSyncAccounts: 'BagSync',
} as const
type PayloadName = keyof typeof payloads

const launcherScripts = [
  { name: 'Bootstrap.lua', text: toCrlf(bootstrapLua) },
  { name: 'BGLite.lua', text: toCrlf(bgLiteLua) },
  { name: 'BGNext.lua', text: toCrlf(bgNextLua) },
  { name: 'Syndicator.lua', text: toCrlf(syndicatorLua) },
  { name: 'BagSync.lua', text: toCrlf(bagSyncLua) },
]
const loaderText = toCrlf(payloadLua)

function accountFile(id: string): string {
  return id + extension
}

function listedAccounts(name: PayloadName, toc: string): string[] {
  return parseTocFiles(toc)
    .filter((file) => file !== accountFile(name) && file.endsWith(extension))
    .map((file) => file.slice(0, -extension.length))
    .filter(isValidAccountName)
}

function renderPayloadToc(name: PayloadName, files: readonly string[], interfaceVersion: number) {
  const toc = fillTemplate(payloadToc, {
    INTERFACE: String(interfaceVersion),
    ADDON: name,
    HOST: payloads[name],
  })
  return [toCrlf(toc).trimEnd(), '', ...files].join('\r\n')
}

/** A generated payload addon shares one launcher with the other profiles. */
export function createAccountAddon(name: PayloadName) {
  const loaderFile = `${name}.lua`
  const tocFile = `${name}.toc`

  function syncedAccounts(existing: ExistingOutput): string[] {
    const toc = existing.files.get(tocFile)
    return toc && /^## X-WTFSync-Payload:[ \t]*2[ \t]*\r?$/m.test(toc)
      ? listedAccounts(name, toc)
      : []
  }

  function renderToc(accountFiles: readonly string[], interfaceVersion: number): string {
    return renderPayloadToc(name, accountFiles, interfaceVersion)
  }

  function supportingAddon(client: ClientInfo): SupportingAddonOutput {
    return {
      addon: launcherName,
      files: [
        ...launcherScripts,
        {
          name: `${launcherName}.toc`,
          text: toCrlf(fillTemplate(bootstrapToc, { INTERFACE: String(client.interfaceVersion) })),
        },
      ],
    }
  }

  function render({ accounts, failed, existing, client }: RenderInput<string>): RenderOutput {
    const files = accounts.map(({ id, data }) => ({ name: accountFile(id), text: data }))
    const previous = syncedAccounts(existing)
    // An account that failed this time keeps its previous file and entry.
    const kept = failed.filter((id) => previous.includes(id) && existing.files.has(accountFile(id)))
    const listed = [...accounts.map(({ id }) => id), ...kept].sort()
    files.push(
      { name: loaderFile, text: loaderText },
      { name: tocFile, text: renderToc(listed.map(accountFile), client.interfaceVersion) },
    )
    // Only files the previous toc listed are ours to delete.
    const remove = previous.filter((id) => !listed.includes(id)).map(accountFile)
    return { files, remove }
  }

  return { syncedAccounts, renderToc, render, supportingAddon }
}
