import type { AddonProfile } from '../core/profile'
import { biaoge } from './biaoge'
import { bgnext } from './bgnext'
import { syndicatorSync } from './syndicator'

/** Every supported addon, in display order. Register new profiles here. */
export const profiles: readonly AddonProfile[] = [biaoge, bgnext, syndicatorSync]

/** Profile shown first in the UI. */
export const defaultProfile: AddonProfile = biaoge

export function findProfile(id: string): AddonProfile | undefined {
  return profiles.find((profile) => profile.id === id)
}
