import { expect, it } from 'vite-plus/test'

import type { ProfileStatus } from '../../src/composables/useSync'
import type { Character } from '../../src/core/profile'
import { buildWorkbenchAccounts } from '../../src/lib/workbench'
import { profiles } from '../../src/profiles'

function status(...accounts: [string, Character[]][]): ProfileStatus {
  return {
    accounts: accounts.map(([id, characters]) => ({
      id,
      characters,
      modifiedAt: 1000,
      hasData: true,
      failure: null,
    })),
    outputExists: false,
    requiredAddonInstalled: true,
    syncedAccounts: [],
  }
}

it('matches full Forever names across sources within the same account and shows each source’s data', () => {
  expect(profiles.map(({ requiredAddon }) => requiredAddon)).toEqual([
    'BagSync',
    'BGLite',
    'BGNext',
    'Syndicator',
  ])
  const accounts = buildWorkbenchAccounts(
    profiles,
    {
      bgnext: status(['100#1', [{ name: '微雨 星光', realm: '0', level: 35, data: ['raid'] }]]),
      syndicator: status(['100#1', [{ name: '微雨-星光', realm: 'RP', data: ['bank'] }]]),
      bagsync: status(
        ['100#1', [{ name: '微雨 星光', realm: '角色扮演', data: ['equipment'] }]],
        ['100#2', [{ name: '微雨 星光', realm: '角色扮演', data: ['bags'] }]],
      ),
    },
    true,
  )
  expect(accounts.map(({ id, characters }) => [id, characters.length])).toEqual([
    ['100#1', 1],
    ['100#2', 1],
  ])
  expect(accounts[0].characters[0]).toMatchObject({
    name: '微雨 星光',
    realm: '角色扮演',
    level: 35,
    sources: [
      { addon: 'BagSync', data: ['equipment'] },
      { addon: 'BGNext', data: ['raid'] },
      { addon: 'Syndicator', data: ['bank'] },
    ],
  })
})

it('keeps same-name characters in different realms apart while joining Time realm aliases', () => {
  const accounts = buildWorkbenchAccounts(
    profiles,
    {
      biaoge: status([
        '100#1',
        [
          { name: '星光', realm: '时光II-旧冠名' },
          { name: '星光', realm: '时光III' },
        ],
      ]),
      syndicator: status(['100#1', [{ name: '星光', realm: '时光II 新冠名', data: ['bags'] }]]),
    },
    false,
  )
  expect(accounts[0].characters.map(({ realm, sources }) => [realm, sources.length])).toEqual([
    ['时光II', 2],
    ['时光III', 1],
  ])
})
