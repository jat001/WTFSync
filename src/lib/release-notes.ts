import changelog from '../../CHANGELOG.md?raw'
import { getReleaseHistory } from './changelog'

export const releaseHistory = getReleaseHistory(changelog)
