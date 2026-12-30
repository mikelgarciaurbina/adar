import { View } from 'react-native'
import { Canvas, FilterMode, Image as Picture, ImageFormat, MipmapMode, Skia } from '@shopify/react-native-skia'
import { byteLength } from 'base64-js'
import * as ImagePicker from 'expo-image-picker'
import { MAX_IMAGE_BYTES, type MobileTerminal } from '@adar/mobile-protocol'
import { checkNewPath } from '@adar/core'
import { Hint, Label, fill, inset, row } from '../components/ui'
import { transfer } from '../components/dialogs'
import { notify } from '../connection/session'
import { photoInfo, reducedSize } from './imageModel'

type Pending=NonNullable<MobileTerminal['pendingImages']>[number]
export const pictureLabel=(f:Pick<Pending,'format'|'bytes'>)=>f.format+' · '+
  (f.bytes>=1_048_576?(f.bytes/1_048_576).toFixed(1)+' MB':f.bytes>=1024?Math.ceil(f.bytes/1024)+' KB':f.bytes+' B')

// ImagePicker base64 can be JPEG even for an original PNG. Preserve a
// selected PNG's transparency when the local export is available. Always
// preview the bytes actually sent, with no silent switch to a remote URI.
async function imageData(asset:ImagePicker.ImagePickerAsset) {
  if (asset.mimeType==='image/png' && /^file:\/\/\//i.test(asset.uri) && (asset.fileSize??0)<=MAX_IMAGE_BYTES*2) {
    try {
      const original=Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(asset.uri))
      if (original && original.width()*original.height()<=8_388_608) {
        const png=original.encodeToBase64(ImageFormat.PNG)
        if (png && byteLength(png)<=MAX_IMAGE_BYTES) return png
      }
    } catch { /* The picker also exports a standard JPEG. */ }
  }
  return asset.base64
}

const MAX_PIXELS=16_777_216
const fits=(data:string)=>data.length<=5_600_000 && byteLength(data)<=MAX_IMAGE_BYTES

// A camera's photo can have more pixels, or weigh more, than the Mac accepts.
// The smaller copy is drawn in memory: upright, and without the photo's EXIF.
function reduce(data:string) {
  let source=Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(data))
  for (const pixels of [MAX_PIXELS/2,MAX_PIXELS/4,MAX_PIXELS/8]) {
    if (!source) return
    const from={width:source.width(),height:source.height()}, to=reducedSize(from,pixels)
    const surface=Skia.Surface.Make(to.width,to.height)
    if (!surface) return
    surface.getCanvas().drawImageRectOptions(source,Skia.XYWHRect(0,0,from.width,from.height),
      Skia.XYWHRect(0,0,to.width,to.height),FilterMode.Linear,MipmapMode.Linear)
    source=surface.makeImageSnapshot()
    const smaller=source.encodeToBase64(ImageFormat.JPEG,85)
    if (smaller && fits(smaller)) return smaller
  }
}

export async function chooseImage(target:string,current:()=>boolean) {
  const selection=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsMultipleSelection:false,quality:.85,base64:true})
  if (selection.canceled || !current()) return
  const asset=selection.assets[0]
  // Reading a larger one could take more memory than the app is given.
  if (!asset || asset.width*asset.height>4*MAX_PIXELS) { notify('Choose an image of up to 64 megapixels.');return }
  let data=await imageData(asset)
  if (!current()) return
  const large=!!data && (asset.width*asset.height>MAX_PIXELS || !fits(data))
  if (data && large) data=reduce(data)
  if (!data || !fits(data)) { notify('Could not prepare the image. Choose another one.');return }
  const format=data.startsWith('/9j/')?'JPEG':data.startsWith('iVBORw0KGgo')?'PNG':undefined
  const image=format && Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(data))
  if (!format || !image || image.width()*image.height()>MAX_PIXELS) { notify('Could not read the image. Choose a PNG or JPEG.');return }
  const suggested=(asset.fileName??'').replace(/[\/\\\p{Cc}\p{Cf}]/gu,'-').trim()
  const file=!suggested || suggested.length>200 || checkNewPath(suggested) ? 'captura.'+(format==='PNG'?'png':'jpg'):suggested
  const meta=pictureLabel({format,bytes:byteLength(data)})
  const approved=await transfer('Send a screenshot to the Mac',<View style={[inset,{gap:14}]}>
    <View style={row}>
      <Canvas style={{width:84,height:84,backgroundColor:'#DFDFDF',borderRadius:10}}>
        <Picture image={image} x={2} y={2} width={80} height={80} fit="contain"/>
      </Canvas>
      <View style={fill}><Label medium>{file}</Label>
        <Hint>From this device · {photoInfo({width:image.width(),height:image.height()})}{large && ', reduced from '+photoInfo(asset)}</Hint>
        <Hint>Copy for the Mac · {meta}</Hint></View>
    </View>
    <View><Hint>Agent session</Hint><Label size={15}>{target}</Label></View>
    <View><Hint>Destination on the Mac</Hint><Label size={15}>Adar / mobile / attachments · temporary</Label></View>
    <Hint>Its path will be added to the draft. You can take it out before preparing the message. The agent may ask for permission to read it when you press Enter.</Hint>
  </View>,'Add to the draft')
  if (approved && current()) return {file,data,meta}
}
