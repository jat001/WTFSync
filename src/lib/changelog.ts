export function compareReleaseVersions(left: string, right: string): number {
  const [leftMajor, leftMinor, leftPatch] = left.split('.').map(Number)
  const [rightMajor, rightMinor, rightPatch] = right.split('.').map(Number)
  return leftMajor - rightMajor || leftMinor - rightMinor || leftPatch - rightPatch
}

export function getReleaseHistory(changelog: string) {
  return changelog
    .replace(/\r\n?/g, '\n')
    .split(/^## /m)
    .slice(1)
    .flatMap((section) => {
      const newline = section.indexOf('\n')
      if (newline === -1) return []

      const tag = section.slice(0, newline).trimEnd()
      const notes = section.slice(newline + 1).trim()
      return /^v\d+\.\d+\.\d+$/.test(tag) && notes ? [{ version: tag.slice(1), notes }] : []
    })
    .sort((left, right) => compareReleaseVersions(right.version, left.version))
}

export function getReleaseNotes(changelog: string, tag: string): string {
  return getReleaseHistory(changelog).find(({ version }) => `v${version}` === tag)?.notes ?? ''
}
