// Stand-ins for external accounts. Imported by tests only. Never contacts a provider.
import type { Data } from '../../packages/mobile-protocol'

export function hosting(head:string,base:string,provider:NonNullable<Data['pulls']>['provider']='github',number=84) {
  const at=new Date(1_770_000_000_000).toISOString()
  const author='jon', viewer='ane-dev'
  const title='Evitar cobros duplicados'
  const body='Guarda el recibo por cada clave. Si el cliente repite el pedido, devuelve el mismo recibo sin volver a cobrar.'
  const repo:NonNullable<Data['pulls']>={
    provider,host:'provider.example.org',owner:'Tienda',name:'api',remote:'origin',webUrl:'https://provider.example.org/Tienda/api',viewer,
    defaultBranch:'main',mergeMethods:['squash','merge','rebase'],deleteBranchOnMerge:false,canMerge:true,reportsConflicts:true,mergeChecks:true,
    pulls:[{
      provider,number,title,body,url:'https://provider.example.org/Tienda/api/pull/'+number,state:'open',author,authorName:'Jon Aldekoa',
      headRef:'feature/pagos',headSha:head,headFork:null,baseRef:'main',createdAt:at,updatedAt:at,closedAt:null,additions:3,deletions:1,
      commitCount:3,checks:'passed',checkRuns:[{name:'test (ubuntu)',state:'passed',url:null},{name:'lint',state:'passed',url:null}],
      review:'review-required',approvedBy:[],changesRequestedBy:[],reviewRequests:[viewer],reviewRequested:true,mergeable:'clean',
      mergeBlocked:false,viewerIsAuthor:false,openTasks:0
    }]
  }
  const review:Data['review']={
    number,nodeId:'pr'+number,viewer,title,body,author,headSha:head,baseSha:base,
    features:{viewed:provider==='github'?'service':'adar',multiLine:provider==='github'||provider==='gitlab',
      suggestions:provider==='github'||provider==='gitlab'?provider:null,events:['comment','approve','request-changes']},
    viewed:{},threads:[{id:'one',path:'src/receipts.ts',side:'RIGHT',line:1,startLine:null,originalLine:1,resolved:false,
      outdated:false,canResolve:true,canReply:true,writtenOn:head,comments:[{id:100,author,body:'¿Deberíamos reutilizar la clave del recibo?',createdAt:at,viewerDidAuthor:false}]}],
    reviews:[],comments:[],reviewers:[{login:viewer,verdict:'requested'}],pendingOnService:null,
    timeline:[{kind:'review-requested',at,actor:author,reviewer:viewer}]
  }
  return {repo,review,pr:repo.pulls[0]}
}
