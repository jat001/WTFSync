import type { AddonProfile } from '../core/profile'
import { bagsync } from './bagsync'
import { biaoge } from './biaoge'
import { bgnext } from './bgnext'
import { syndicatorSync } from './syndicator'

/** Every supported addon, sorted alphabetically by its name in the game. */
export const profiles: readonly AddonProfile[] = [bagsync, biaoge, bgnext, syndicatorSync].sort(
  (a, b) => a.requiredAddon.localeCompare(b.requiredAddon, 'en', { sensitivity: 'base' }),
)
