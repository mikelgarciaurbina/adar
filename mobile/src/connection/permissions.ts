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
  if (p && !p.available) return 'Vuelve a abrir la carpeta en Adar en el Mac.'
  const missing = required.filter(g => !p?.grants.includes(g))
  const where = 'En el Mac, abre Settings → Mobile → Access'
  if (!missing.length || missing.includes('status')) return where + ' y revisa las carpetas compartidas con este dispositivo.'
  const names = missing.map(g => '«' + desktopGrantNames[g] + '»')
  const switches = names.length > 1 ? names.slice(0,-1).join(', ') + ' y ' + names.at(-1) : names[0]
  return where + ' y activa ' + switches + (p?.groupSession ? ' para este grupo.' : ' para esta carpeta.')
}
