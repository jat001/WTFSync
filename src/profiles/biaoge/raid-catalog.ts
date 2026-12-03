import type { Expression, Statement, TableConstructorExpression } from 'luaparse'

import type { FileSystem } from '../../core/fs'
import { decodeLuaString, parseLuaSource } from '../../core/lua/parser'
import { basename, joinPath } from '../../core/paths'
import { addonDir, readClientInfo } from '../../core/wow'
import { raidNames } from './overview-names'

export interface BillLayout {
  name: string
  /** The fine section. Expenses and totals follow it. */
  lastIncome?: number
  bosses?: readonly (string | undefined)[]
}

export interface RaidCatalog {
  bills: ReadonlyMap<string, BillLayout>
  instances: ReadonlyMap<number, string>
  roleRaids: ReadonlyMap<string, ReadonlyMap<string, string>>
}

type Scope = Map<string, Expression | undefined>

function table(node: Expression | undefined): TableConstructorExpression | undefined {
  return node?.type === 'TableConstructorExpression' ? node : undefined
}

function field(node: Expression | undefined, name: string): Expression | undefined {
  return table(node)?.fields.find(
    (entry) => entry.type === 'TableKeyString' && entry.key.name === name,
  )?.value
}

function rows(node: Expression | undefined): Expression[] {
  return (table(node)?.fields ?? [])
    .filter((entry) => entry.type === 'TableValue')
    .map(({ value }) => value)
}

function identifier(node: Expression | undefined): string | undefined {
  return node?.type === 'Identifier' ? node.name : undefined
}

function member(node: Expression, base: string): string | undefined {
  return node.type === 'MemberExpression' && identifier(node.base) === base
    ? node.identifier.name
    : undefined
}

function label(node: Expression | undefined): string | undefined {
  // The Chinese locale uses the original text as its localization key.
  if (node?.type === 'IndexExpression' && identifier(node.base) === 'L') node = node.index
  return node?.type === 'StringLiteral' ? decodeLuaString(node.value).replace(/\n/g, '') : undefined
}

function number(node: Expression | undefined): number | undefined {
  if (
    node?.type === 'UnaryExpression' &&
    node.operator === '-' &&
    node.argument.type === 'NumericLiteral'
  )
    return -node.argument.value
  return node?.type === 'NumericLiteral' ? node.value : undefined
}

function lookup(node: Expression | undefined, scope: Scope): Expression | undefined {
  return node?.type === 'Identifier' ? scope.get(node.name) : node
}

function argumentsOf(nodes: Expression[], scope: Scope): (Expression | undefined)[] {
  const [node] = nodes
  if (nodes.length === 1 && node?.type === 'CallExpression' && identifier(node.base) === 'unpack') {
    return rows(lookup(node.arguments[0], scope))
  }
  return nodes.map((node) => lookup(node, scope))
}

function checkFlag(node: Expression, flags: ReadonlySet<string>): boolean | undefined {
  const key = member(node, 'BG')
  if (key?.startsWith('Is')) return flags.has(key)
  if (node.type === 'UnaryExpression' && node.operator === 'not') {
    const value = checkFlag(node.argument, flags)
    return value === undefined ? undefined : !value
  }
  return undefined
}

/** Visit only declarations and the literal registration loops used by the addon's databases. */
function walk(
  body: readonly Statement[],
  flags: ReadonlySet<string>,
  visit: (statement: Statement, scope: Scope) => void,
  scope: Scope = new Map(),
): void {
  for (const statement of body) {
    visit(statement, scope)
    switch (statement.type) {
      case 'LocalStatement': {
        const values = statement.init.map((node) => lookup(node, scope))
        statement.variables.forEach(({ name }, index) => scope.set(name, values[index]))
        break
      }
      case 'FunctionDeclaration': {
        const name = statement.isLocal && statement.identifier && identifier(statement.identifier)
        if (name) scope.set(name, statement)
        break
      }
      case 'DoStatement':
        walk(statement.body, flags, visit, new Map(scope))
        break
      case 'IfStatement': {
        for (const clause of statement.clauses) {
          const enabled = clause.type === 'ElseClause' ? true : checkFlag(clause.condition, flags)
          if (enabled === false) continue
          if (enabled) walk(clause.body, flags, visit, new Map(scope))
          break
        }
        break
      }
      case 'ForGenericStatement': {
        const [iterator] = statement.iterators
        const variable = statement.variables[1]?.name
        if (
          !variable ||
          iterator?.type !== 'CallExpression' ||
          identifier(iterator.base) !== 'ipairs'
        )
          break
        for (const row of rows(lookup(iterator.arguments[0], scope))) {
          const nested = new Map(scope)
          nested.set(variable, row)
          walk(statement.body, flags, visit, nested)
        }
        break
      }
    }
  }
}

function clientFlags(flavor: string, version?: number): ReadonlySet<string> {
  if (flavor === '_forever_' || (version !== undefined && version >= 16000 && version < 17000))
    return new Set(['IsForever'])
  const interfaceVersion =
    version ??
    (
      {
        _classic_era_: 11509,
        _anniversary_: 20506,
        _classic_titan_: 38002,
        _classic_: 50505,
        _retail_: 120100,
      } as Record<string, number>
    )[flavor]
  if (!interfaceVersion) return new Set()
  if (interfaceVersion < 20000)
    return new Set(['IsVanilla', flavor.includes('sod') ? 'IsVanilla_Sod' : 'IsVanilla_60'])
  if (interfaceVersion < 30000) return new Set(['IsTBC'])
  if (interfaceVersion < 38000) return new Set(['IsWLK', 'IsWLK_80'])
  if (interfaceVersion < 40000) return new Set(['IsWLK', 'IsTitan'])
  if (interfaceVersion < 50000) return new Set(['IsCTM'])
  if (interfaceVersion < 60000) return new Set(['IsMOP'])
  return new Set(['IsRetail'])
}

function readBillDatabase(body: Statement[], flags: ReadonlySet<string>) {
  const sections = new Map<string, number>()
  const names = new Map<string, string>()
  const instanceIds = new Map<string, number[]>()
  const instances = new Map<number, string>()

  function addInstance(raid: string, id: number, title?: string) {
    const possibleName = raidNames.get(id) ?? title
    if (possibleName) instances.set(id, possibleName)
    const ids = instanceIds.get(raid) ?? []
    if (!ids.includes(id)) ids.push(id)
    instanceIds.set(raid, ids)
  }

  walk(body, flags, (statement, scope) => {
    if (statement.type === 'AssignmentStatement') {
      const [target] = statement.variables
      if (target.type !== 'IndexExpression' || member(target.base, 'BG') !== 'FBIDtable') return
      const raid = label(lookup(statement.init[0], scope))
      const id = number(lookup(target.index, scope))
      if (raid && id !== undefined) addInstance(raid, id)
      return
    }
    if (statement.type !== 'CallStatement' || statement.expression.type !== 'CallExpression') return
    const call = statement.expression
    const name = identifier(call.base)
    if (name !== 'AddDB' && name !== 'AddOneBoss') return
    const args = argumentsOf(call.arguments, scope)
    const raid = label(args[0])
    if (!raid) return
    const definition = scope.get(name)
    if (
      name === 'AddDB' &&
      definition?.type === 'FunctionDeclaration' &&
      identifier(definition.parameters[1]) === 'width'
    ) {
      const lastIncome = number(args[4])
      if (lastIncome && Number.isSafeInteger(lastIncome) && lastIncome >= 2)
        sections.set(raid, lastIncome)
      return
    }
    const id = number(args[1])
    if (id === undefined) return
    const title = label(args[7])
    if (title) names.set(raid, title)
    addInstance(raid, id, title)
  })

  const bills = new Map<string, BillLayout>()
  for (const raid of new Set([...instanceIds.keys(), ...sections.keys()])) {
    const zones = (instanceIds.get(raid) ?? []).flatMap((id) => instances.get(id) ?? [])
    bills.set(raid, {
      name: names.get(raid) ?? (zones.join('、') || raid),
      lastIncome: sections.get(raid),
    })
  }
  return { bills, instances }
}

function readBossNames(body: Statement[], flags: ReadonlySet<string>) {
  const sets = new Map<string, (string | undefined)[]>()
  const appended = new Map<TableConstructorExpression, Expression[]>()
  walk(body, flags, (statement, scope) => {
    if (statement.type !== 'CallStatement' || statement.expression.type !== 'CallExpression') return
    const call = statement.expression
    const method = identifier(call.base)
    const [first, second] = argumentsOf(call.arguments, scope)
    if (method === 'tinsert') {
      const list = table(first)
      if (!list || !second) return
      const extra = appended.get(list) ?? []
      extra.push(second)
      appended.set(list, extra)
    } else if (method === 'AddDB' || method === 'RegisterBossSet') {
      const raid = label(first)
      const list = table(second)
      if (raid && list)
        sets.set(
          raid,
          [...rows(list), ...(appended.get(list) ?? [])].map((row) => label(field(row, 'name'))),
        )
    }
  })
  return sets
}

function readForeverRaids(
  body: Statement[],
  bills: Map<string, BillLayout>,
  instances: Map<number, string>,
) {
  for (const statement of body) {
    if (
      statement.type !== 'AssignmentStatement' ||
      member(statement.variables[0], 'BG') !== 'ForeverRaids'
    )
      continue
    for (const row of rows(statement.init[0])) {
      const raid = label(field(row, 'id'))
      const name = label(field(row, 'name'))
      if (!raid || !name) continue
      const bosses = rows(field(row, 'bosses')).map(label)
      bills.set(raid, { name, bosses, lastIncome: bosses.length + 2 })
      const id = number(field(row, 'mapID'))
      if (id !== undefined) instances.set(id, name)
    }
  }
}

function readRoleRaids(body: Statement[]) {
  const families = new Map<string, Map<string, string>>()
  for (const statement of body) {
    if (statement.type !== 'LocalStatement' || statement.variables[0].name !== 'CATALOG') continue
    for (const family of table(statement.init[0])?.fields ?? []) {
      if (family.type !== 'TableKeyString') continue
      const raids = new Map<string, string>()
      for (const entry of rows(field(family.value, 'raidColumns'))) {
        if (entry.type !== 'CallExpression' || identifier(entry.base) !== 'raid') continue
        const key = label(entry.arguments[0])
        const name = label(entry.arguments[3]) ?? label(entry.arguments[2])
        if (key && name) raids.set(key, name)
      }
      families.set(family.key.name, raids)
    }
  }
  return families
}

async function readSource(fs: FileSystem, path: string): Promise<Statement[]> {
  try {
    return parseLuaSource(await fs.readFile(path)).ast.body
  } catch {
    // The addon's source may be absent or in the middle of an update.
    return []
  }
}

export async function loadRaidCatalog(
  fs: FileSystem,
  gameDir: string,
  addon: 'BGLite' | 'BGNext',
): Promise<RaidCatalog> {
  const dir = addonDir(gameDir, addon)
  const flavor = basename(gameDir)
  const [client, database, bossNames, forever, roles] = await Promise.all([
    readClientInfo(fs, gameDir),
    readSource(fs, joinPath(dir, 'Core', 'DB', 'DB.lua')),
    readSource(fs, joinPath(dir, 'Core', 'DB', 'DB_BossName.lua')),
    addon === 'BGNext' ? readSource(fs, joinPath(dir, 'Core', 'BGNext', 'ForeverRaids.lua')) : [],
    addon === 'BGNext'
      ? readSource(fs, joinPath(dir, 'Core', 'BGNext', 'OwnCharactersCatalog.lua'))
      : [],
  ])
  const flags = clientFlags(flavor, client?.interfaceVersion)
  const { bills, instances } = readBillDatabase(database, flags)
  for (const [raid, bosses] of readBossNames(bossNames, flags)) {
    const layout = bills.get(raid)
    if (layout) bills.set(raid, { ...layout, bosses })
  }
  if (flags.has('IsForever')) readForeverRaids(forever, bills, instances)
  return { bills, instances, roleRaids: readRoleRaids(roles) }
}
