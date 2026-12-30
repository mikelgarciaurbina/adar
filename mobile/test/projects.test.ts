import assert from 'node:assert/strict'
import test from 'node:test'
import { action, type Project } from '@adar/mobile-protocol'
import { groupNote, locationsFor, matchesProject, projectAction, projectNote, projectRowLabel, restyle, shortProject } from '../src/features/projectModel'
import { jobOnPage } from '../src/connection/receipts'

const p={id:'folder',name:'api',group:'Tienda',branch:'revisión/facturas',location:'area/ventas/api',
  plain:true,available:true,grants:['status','git','edit']} as Project

test('Project search keeps matching the original name and group under a local alias, with accents or a path',()=>{
  const edited={...p,name:'Cobros',group:'Mi trabajo'}
  assert.equal(shortProject(p),'Tienda / area/ventas/api')
  assert.equal(shortProject(edited),'Mi trabajo / Cobros · area/ventas/api')
  for (const q of ['Api TieNda','revisión','revision/facturas','trabajo cobros','area/ventas']) {
    assert.equal(matchesProject(edited,p,q),true,q)
  }
  assert.equal(matchesProject(edited,p,'otro cobros'),false)
})

test('Spoken project rows identify the group, agent dot and incoming and outgoing arrows',()=>{
  const project={...p,plain:false,active:true,ahead:1,behind:4,changes:2,conflicts:1}
  assert.equal(projectRowLabel(project,'main',true,false),
    'api, Grupo Tienda, main, Activa en el Mac, Un agente necesita respuesta, 1 conflicto, 2 cambios, 1 commit por subir, 4 commits por traer')
  assert.equal(projectRowLabel({...p,group:'Reservas'},'2 sesiones en el Mac',false,true),
    'api, Grupo Reservas, 2 sesiones en el Mac')
  assert.equal(projectRowLabel({...project,available:false},'Carpeta no disponible',true,false),
    'api, Grupo Tienda, Carpeta no disponible')
})

test('A linked worktree says whose it is, and only that it is one when its main repository is not shared',()=>{
  const linked={...p,plain:false,location:undefined,worktreeOf:'api'} as Project
  assert.equal(projectNote(linked),'revisión/facturas · worktree de api')
  assert.equal(projectNote({...linked,worktreeOf:''}),'revisión/facturas · worktree')
  assert.equal(projectNote({...linked,worktreeOf:undefined,location:'area/api'}),'revisión/facturas · area/api')
  assert.equal(projectRowLabel(linked,projectNote(linked),false,false),'api, Grupo Tienda, revisión/facturas · worktree de api')
})

test('Groups with the same name are told apart by their projects',()=>{
  const group=(id:string,name:string)=>({id,name,color:'fern',icon:'folder'})
  const groups=[group('a','Tienda'),group('b','Tienda'),group('c','Reservas')]
  const projects=[['a','api'],['a','web'],['a','app'],['b','api'],['c','notas']].map(([groupId,name])=>({...p,id:groupId+name,groupId,name}) as Project)
  projects.push({...p,groupId:'b',name:'Tienda',groupSession:true} as Project)
  assert.deepEqual(groups.map(g=>groupNote(g,groups,projects)),['api, web y 1 más','api',''])
})

test('Changing one thing of a group keeps an icon and a colour that are not on the lists',()=>{
  const g={id:'a',name:'Tienda',color:'#a1b2c3',icon:'icons/logo.svg'}
  assert.deepEqual(restyle(g,'name','Compras'),{...g,name:'Compras',local:undefined})
  assert.deepEqual(restyle({...g,local:true},'color','sea'),{...g,color:'sea',local:true})
})

test('Only shared plain folders can host a new project. Opening requires fewer permissions',()=>{
  const withoutEdit={...p,id:'read',grants:['status','git']} as Project
  const all=[p,withoutEdit,{...p,groupSession:true},{...p,available:false},{...p,plain:false}]
  assert.deepEqual(locationsFor(all,'open'),[p,withoutEdit])
  assert.deepEqual(locationsFor(all,'init'),[p])
  assert.deepEqual(locationsFor(all,'clone'),[p])
  assert.deepEqual(locationsFor([], 'clone'),[])
})

test('New project previews omit empty optional branches and block unsafe destinations before confirmation',()=>{
  const url='https://git.example.test/pagos.git'
  assert.deepEqual(projectAction('clone',' api ',url,'  ').value,{kind:'clone',folder:'api',url})
  assert.deepEqual(projectAction('init','ignored','',' mi-rama ').value,{kind:'init',branch:'mi-rama'})
  assert.equal(projectAction('open','    ',url,'').value,undefined)
  assert.equal(projectAction('init','api',url,'').value,undefined)
  for (const branch of ['--force','feature/../name','@{3}','a b']) assert.ok(projectAction('clone','api',url,branch).error)
  for (const name of ['path/api','../x','.git','/tmp','a\\b']) assert.ok(projectAction('open',name,url,'').error)
  for (const remote of ['file:///tmp/other','https://user:token@host/repo','git@host:repo?access=secret','http://example.test/other']) {
    assert.ok(projectAction('clone','api',remote,'main').error)
    for (const kind of ['addRemote','setRemote']) assert.equal(action.safeParse({kind,remote:'origin',url:remote}).success,false)
  }
  for (const remote of [url,'git@example.test:demo/repo.git','ssh://git@example.test:2222/demo/repo.git']) {
    const {value}=projectAction('clone','api',remote,'feature/pagos')
    assert.ok(action.safeParse(value).success)
  }
  for (const name of ['  ','Usuario <correo>','Juan\nTest']) {
    assert.equal(action.safeParse({kind:'identity',name,email:'qa@example.org'}).success,false)
  }
})
test('Only the form that submitted this exact clone replaces the progress banner',()=>{
  const job={id:'one',at:10,project:'parent',kind:'clone'}
  assert.equal(jobOnPage(job,{home:'projects',detail:{kind:'newProject',submitted:job.id}}),true)
  assert.equal(jobOnPage(job,{home:'projects',detail:{kind:'newProject',submitted:'different'}}),false)
  assert.equal(jobOnPage(job,{home:'projects',detail:{kind:'settings'}}),false)
})
