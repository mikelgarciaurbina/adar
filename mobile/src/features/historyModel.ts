import type { Action, Result, Workspace } from '@adar/mobile-protocol'

const labels={
  commit:'el commit',amend:'la modificación del commit',reword:'el cambio de mensaje',reset:'el reset',
  cherryPick:'el cherry-pick',revert:'el revert',merge:'el merge',pull:'el pull',rebase:'el rebase',
  interactive:'el rebase interactivo',checkout:'el cambio de rama',push:'el push'
}
type Mode='keep'|'mixed'|'soft'|'switch'|'published'
type Intent={
  kind:keyof typeof labels;before:string;branch:string;mode:Mode;sourceBranch?:string;target?:string
  fastForward?:boolean;single?:boolean
}
export type Movement=Intent & {after:string;done:boolean;indexStamp?:string}
export type History={
  move?:Movement
  pending?:{id:string;action:Intent|null|'reverse'}
}

// Keep only the reviewed refs and the operation, never a request body. null
// invalidates the previous offer on success. undefined leaves it untouched.
export function intentFor(w:Workspace,a:Action):Intent|null|undefined {
  const {sha:before,branch}=w.head
  if (!(a.kind in labels)) {
    if (['detach','rename','abort','continue','skip'].includes(a.kind) || (a.kind==='branch' && a.checkout)) return null
    return
  }
  if (!before || !branch || w.state!=='none' || w.status.conflicted.length) return null
  const prepared=!!w.status.staged.length
  const dirty=prepared||!!w.status.unstaged.length
  switch (a.kind) {
    case 'push':return {kind:a.kind,branch,before,mode:'published',target:a.remote+'/'+a.target}
    case 'checkout':
      return dirty || a.branch===branch ? null :
        {kind:a.kind,branch:a.branch,before,sourceBranch:branch,target:a.expected,mode:'switch'}
    case 'commit':case 'reword':
      return {kind:a.kind==='commit' && a.amend?'amend':a.kind,branch,before,mode:'soft',single:a.kind==='commit'&&!a.amend}
    case 'reset':
      if ((a.mode!=='soft' && prepared) || (a.mode==='hard' && dirty)) return null
      return {kind:a.kind,branch,before,mode:a.mode==='hard'?'keep':a.mode,target:a.sha}
    case 'cherryPick':case 'revert':case 'merge':case 'rebase':case 'pull':case 'interactive':
      return prepared ? null : {kind:a.kind,branch,before,mode:'keep',
        fastForward:a.kind==='pull' && (a.mode==='ff-only'||!w.status.ahead),
        single:a.kind==='revert'||a.kind==='cherryPick'&&a.shas.length===1}
    default:return null
  }
}

export function ends(move:Movement) {
  const {before,after,branch,sourceBranch=branch,done}=move
  return done ? {from:before,to:after,fromBranch:sourceBranch,toBranch:branch} :
    {from:after,to:before,fromBranch:branch,toBranch:sourceBranch}
}

export function settleMove(state:History,result:Result):History {
  const {pending,move}=state
  if (!pending || pending.id!==result.id || result.status==='unknown' || result.status==='running') return state
  if (result.status==='failed') return {move}
  const action=pending.action
  if (result.status!=='done'||result.conflicts?.length||!action) return {}
  if (action==='reverse') {
    if (!move) return {}
    const {from,to,toBranch}=ends(move)
    return result.previous===from && result.sha===to && result.branch===toBranch ?
      {move:{...move,done:!move.done}}:{}
  }
  const after=action.kind==='reword'?result.head:result.sha
  if (action.mode==='published') return after===action.before ?
    {move:{...action,after,done:false,single:!!move?.single && move.after===after && !move.done}} : {}
  if (!after || result.previous!==action.before || action.branch!==result.branch ||
    action.target && action.target!==after || action.mode!=='switch' && action.before===after) return {}
  if (action.mode==='soft' && !result.indexStamp) return {}
  return {move:{...action,after,done:false,indexStamp:result.indexStamp}}
}

export function planMove(w:Workspace,m:Movement) {
  const refs=ends(m)
  const {from,to,fromBranch,toBranch}=refs
  if (w.state!=='none' || w.status.conflicted.length || w.head.branch!==fromBranch) return
  const title=(m.done?'Rehacer ':'Deshacer ')+labels[m.kind]
  // The receipt can arrive before the first workspace refresh.
  if (from!==to && w.head.sha===to) return
  if (w.head.sha!==from) return {...refs,reason:'moved',title} as const
  const unpublished=!m.done && !m.fastForward && !['checkout','reset'].includes(m.kind)
  if (m.mode==='published'||unpublished && w.published) return {...refs,reason:'published',title} as const
  if (unpublished && w.published!==false) return {...refs,reason:'unknown',title} as const
  if (m.mode==='soft' && m.indexStamp!==w.indexStamp) return {...refs,reason:'changed',title} as const
  if (m.mode==='switch') {
    const dest=w.refs.branches.find(b=>b.name===toBranch)
    if (!dest || dest.sha!==to || dest.worktree) return {...refs,reason:'branch',title} as const
    if (w.status.staged.length || w.status.unstaged.length) return {...refs,reason:'dirty',title} as const
  }
  if (m.mode!=='soft' && w.status.staged.length) return {...refs,reason:'index',title} as const
  const action:Action=m.mode==='switch'?{kind:'checkout',branch:toBranch,expected:to}:
    {kind:'reset',sha:to,mode:m.mode,reversal:{indexStamp:w.indexStamp,unpublished}}
  const effect=m.mode==='switch'?'Git cambiará de rama y actualizará los archivos. Conservará ambas ramas.':
    m.mode==='soft'?(!m.done && m.kind==='commit'?
      'Los cambios del commit quedarán preparados. Git conservará el índice y los archivos.':
      'Solo se moverá la rama. Git conservará el índice y los archivos.'):
    m.mode==='mixed'?'Git ajustará el índice al destino. Conservará los archivos sin preparar.':
      'Git actualizará los archivos y conservará los cambios locales compatibles. Si entran en conflicto, se detendrá.'
  return {...refs,action,effect,title}
}
