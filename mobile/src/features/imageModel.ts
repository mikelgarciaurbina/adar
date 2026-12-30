export interface Dimensions {width:number;height:number}

// Use one geometric scale even for differently sized versions. In overlay
// modes both share the original pixel origin. Bound the canvas in physical
// pixels, including on high-density phones.
export function photoLayout(area:Dimensions,left:Dimensions|undefined,right:Dimensions|undefined,zoom:number,pair:boolean,density:number) {
  const w=Math.max(left?.width??1,right?.width??1),h=Math.max(left?.height??1,right?.height??1)
  const total=pair?2*w:w
  const limit=4096/Math.max(1,density)
  const fit=Math.min(area.width/total,area.height/h)
  const scale=Math.min(fit*zoom,limit/total,limit/h)
  const width=total*scale,height=h*scale
  const image=(source?:Dimensions,second=false)=>source && ({
    x:second && pair?width/2:0,y:0,width:source.width*scale,height:source.height*scale
  })
  return {width,height,left:image(left),right:image(right,true),canZoom:scale*total<limit && scale*h<limit,relative:fit?scale/fit:1}
}
// The same proportions in at most this many pixels. Never larger than it was.
export function reducedSize({width,height}:Dimensions,pixels:number):Dimensions {
  const scale=Math.min(1,Math.sqrt(pixels/(width*height)))
  return {width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale))}
}
export function photoInfo(value:Dimensions,bytes?:number) {
  const size=bytes==null?'':bytes>=1_048_576?(bytes/1_048_576).toFixed(1)+' MB':bytes>=1024?Math.ceil(bytes/1024)+' KB':bytes+' B'
  return value.width+' × '+value.height+(size?' · '+size:'')
}
