import { desktopGrantNames, grants, groupGrants, type Grant, type Project } from '@adar/mobile-protocol'

export function grantOptions(p: Pick<Project,'groupSession'>) {
  return p.groupSession ? groupGrants : grants
}

export function accessCount(p: Pick<Project,'groupSession'|'grants'>) {
  const options = grantOptions(p)
  return options.filter(key => p.grants.includes(key)).length + ' / ' + options.length
}

/** Match the switches on the Mac. Never ask for a permission already granted. */
export function accessHelp(required: readonly Grant[], p?: Pick<Project,'grants'|'available'|'groupSession'>) {
  if (p && !p.available) return 'Open the folder in Adar on the Mac again.'
  const missing = required.filter(g => !p?.grants.includes(g))
  const where = 'On the Mac, open Settings → Mobile → Access'
  if (!missing.length || missing.includes('status')) return where + ' and check the folders shared with this device.'
  const names = missing.map(g => '“' + desktopGrantNames[g] + '”')
  const switches = names.length > 1 ? names.slice(0,-1).join(', ') + ' and ' + names.at(-1) : names[0]
  return where + ' and turn on ' + switches + (p?.groupSession ? ' for this group.' : ' for this folder.')
}
