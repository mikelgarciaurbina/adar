import assert from 'node:assert/strict'
import test from 'node:test'
import { hue, night, paper, pillBackground, syntaxInk } from '../src/theme/palette'

// sRGB relative luminance and contrast, WCAG 2.2 1.4.3. Test the final
// surface (including tinted selections), not just text against pure white.
const rgb=(s:string)=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16))
function luminance(s:string) {
  const [r,g,b]=rgb(s).map(x=>x/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b
}
function overlay(bg:string,ink:string,a:number) {
  return '#'+rgb(ink).map((v,i)=>Math.round(v*a/255+rgb(bg)[i]*(1-a/255)).toString(16).padStart(2,'0')).join('')
}
function readable(text:string,bg:string) {
  const a=luminance(text)+.05,b=luminance(bg)+.05
  const ratio=Math.max(a,b)/Math.min(a,b)
  assert.ok(ratio>=4.5,text+' on '+bg+' has contrast '+ratio)
}
for (const t of [night,paper]) {
  const mode=t.dark?'dark':'light'
  test(mode+' labels, ref names, tags and project colours remain legible on selected rows',()=>{
    readable(t.ink,t.fill)
    // The number beside a segment's title, chosen or not.
    for (const bg of [t.bg,t.panel,t.hover,t.selected])
      readable(t.mid,overlay(bg,t.edge.slice(0,7),parseInt(t.edge.slice(7),16)))
    for (const ink of [t.text,t.mid,t.dim,t.accent,t.info,t.good,t.warn,t.bad,...t.hues]) {
      for (const bg of [t.bg,t.panel,t.hover,t.selected]) readable(ink,bg)
      readable(ink,pillBackground(t,ink))
    }
    for (const code of ['#FFFFFF','#000000','#fc6','#ab8','#ff0066','#ff0','#00f','#0f0','#0ff','#E8559A']) {
      const ink=hue(t,code)
      readable(ink,t.selected)
      readable(ink,pillBackground(t,ink))
    }
    assert.equal(hue(t,'bad-value'),t.hues[0])
  })
  test(mode+' banners, agent diff previews and dangerous actions remain readable',()=>{
    for (const ink of [t.accent,t.good,t.bad,t.warn,t.info]) readable(ink,overlay(t.panel,ink,0x12))
    for (const ink of [t.good,t.bad]) readable(ink,overlay(t.panel,ink,0x20))
    readable(t.bad,overlay(t.panel,t.bad,0x16))
  })
  test(mode+' diff text and syntax colours include inline word highlights',()=>{
    for (const [marker,a] of [[t.accent,0x28],[t.info,0x25],[t.good,0x19],[t.bad,0x19]] as const) {
      const bg=overlay(t.bg,marker,a)
      for (const ink of [marker,t.text,t.dim,...Object.values(syntaxInk(t))]) readable(ink,bg)
      for (const diff of [t.good,t.bad])
        for (const ink of [t.text,...Object.values(syntaxInk(t,true))])
          readable(ink,overlay(bg,diff,0x42))
    }
  })
}
