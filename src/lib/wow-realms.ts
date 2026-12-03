export function shortRealmName(name: string): string {
  return /^(时光(?:[IVX]+|[Ⅰ-Ⅻ]|\d+))/.exec(name)?.[1].normalize('NFKC') ?? name
}

export const foreverRulesetNames = {
  PvE: '普通',
  PvP: 'PvP',
  RP: '角色扮演',
  RPPvP: '角色扮演PvP',
  HC: '专家模式',
} as const

export type ForeverRuleset = keyof typeof foreverRulesetNames

export function foreverRuleset(value: string | undefined): ForeverRuleset | undefined {
  return (Object.keys(foreverRulesetNames) as ForeverRuleset[]).find(
    (ruleset) => value === ruleset || value === foreverRulesetNames[ruleset],
  )
}

export function foreverRulesetLabel(ruleset?: ForeverRuleset): string {
  return ruleset ? foreverRulesetNames[ruleset] : '规则集未记录'
}

/** BGNext and Syndicator may use different separators between the two names. */
export function foreverCharacterKey(name: string): string | undefined {
  const parts = name.trim().split(/[\s-]+/u)
  return parts.length === 2 && parts.every(Boolean) ? parts.join(' ').toLowerCase() : undefined
}
