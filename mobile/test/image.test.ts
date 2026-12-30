import test from 'node:test'
import assert from 'node:assert/strict'
import { photoInfo,photoLayout,reducedSize } from '../src/features/imageModel'

test('two releases of an image share one pixel scale without stretching the smaller one',()=>{
  const area={width:400,height:500},a={width:100,height:100},b={width:200,height:200}
  const slide=photoLayout(area,a,b,1,false,3)
  assert.deepEqual(slide.left,{width:200,height:200,x:0,y:0})
  assert.deepEqual(slide.right,{width:400,height:400,x:0,y:0})
  const side=photoLayout(area,a,b,1,true,3)
  assert.deepEqual(side.left,{width:100,height:100,x:0,y:0})
  assert.deepEqual(side.right,{width:200,height:200,x:200,y:0})
  assert.equal(photoInfo(b,4608),'200 × 200 · 5 KB')
})
test('at high zoom the full surface is bounded in device pixels and keeps its aspect ratio',()=>{
  const r=photoLayout({width:2000,height:1000},undefined,{width:4000,height:3000},8,false,3)
  assert.ok(r.width*3<=4096)
  assert.equal(r.height/r.width,.75)
  assert.ok(r.relative<8)
  assert.equal(r.canZoom,false)
})
test('a photo with too many pixels keeps its proportions in the copy for the Mac, and a small one its size',()=>{
  for (const [width,height] of [[8064,6048],[6048,8064],[16_000,3900],[4097,4096]]) {
    const r=reducedSize({width,height},8_388_608)
    assert.ok(r.width*r.height<=8_388_608 && r.width*r.height>8_300_000)
    assert.ok(Math.abs(r.width/r.height-width/height)<.01)
  }
  assert.deepEqual(reducedSize({width:1170,height:2532},8_388_608),{width:1170,height:2532})
  assert.deepEqual(reducedSize({width:40_000_000,height:1},8_388_608).height,1)
})
