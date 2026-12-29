import { groupColorVariants, normalizeHexColor } from '@shared/groupColor'

export const paper = {
  dark: false, bg: '#fbfaf8', panel: '#e9e8e6', hover: '#dfdedc', selected: '#dbdad8', input: '#ffffff',
  line: '#10100e1d', edge: '#10100e36', text: '#10100e', mid: '#343332', dim: '#525250', accent: '#3f6a06',
  fill: '#c5f56a', ink: '#0c0c0c', bad: '#a7192e', good: '#095e46', warn: '#775000', info: '#164f98',
  overlay: '#10100e66', lanes: ['#5f9a12','#12a07a','#2b7fe0','#7b55e0','#e0612e','#c79200'],
  hues: ['#3f6a06','#0c684f','#1b5fb0','#5b3cc0','#9f4119','#7a5800','#6b5a3a','#4a554e']
}
export const night: typeof paper = {
  dark: true, bg: '#0c0c0c', panel: '#171717', hover: '#202020', selected: '#292929', input: '#0c0c0c',
  line: '#f5f5f517', edge: '#f5f5f531', text: '#f5f5f5', mid: '#d0d0d0', dim: '#9d9d9d', accent: '#c5f56a',
  fill: '#c5f56a', ink: '#0c0c0c', bad: '#ff6470', good: '#46e2b4', warn: '#ffd36e', info: '#6cb4ff',
  overlay: '#060606c4', lanes: ['#c5f56a','#46e2b4','#6cb4ff','#b595ff','#ff8c5f','#ffd36e'],
  hues: ['#c5f56a','#46e2b4','#6cb4ff','#b595ff','#ff8c5f','#ffd36e','#eee6d4','#a9b4ac']
}
export type Theme = typeof paper

export function hue(t: Theme, code?: string) {
  const custom=normalizeHexColor(code)
  if (custom) {
    const variants=groupColorVariants(custom)
    return t.dark ? variants.night : variants.dayInk
  }
  const i = ['fern','moss','sea','heather','ember','sun','bone','mist'].indexOf(code ?? '')
  return t.hues[Math.max(0, i)]
}

// Text on a chip has its own surface. Drawing a translucent tint over an
// already selected or tinted row can wash out the label in the light theme.
export function pillBackground(t:Theme, ink:string) {
  const part=(offset:number)=>parseInt(ink.slice(offset,offset+2),16)
  const base=(offset:number)=>parseInt(t.bg.slice(offset,offset+2),16)
  return '#'+[1,3,5].map(i=>Math.round((part(i)+9*base(i))/10).toString(16).padStart(2,'0')).join('')
}

const dark={keyword:'#c2a8ff',string:'#54e4b7',literal:'#ffd36e',function:'#c5f56a',field:'#ff838b',comment:'#aaa9a8'}
const light={keyword:'#6b359b',string:'#006749',literal:'#8d4100',function:'#365b02',field:'#9d1c30',comment:'#5c5b57'}

// Emphasised words sit on both a row highlight and a word highlight.
// Keep the original syntax categories, with stronger foreground contrast.
const onDark={...dark,keyword:'#decffd',field:'#ffc5c9',comment:'#d4d3d1'}
const onLight={keyword:'#4b2869',string:'#064834',literal:'#613005',function:'#294106',field:'#6b1824',comment:'#41413d'}
export function syntaxInk(t:Theme, changed=false) {
  return changed ? (t.dark ? onDark : onLight) : (t.dark ? dark : light)
}
