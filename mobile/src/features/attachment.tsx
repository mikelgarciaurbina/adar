import { View } from 'react-native'
import { Canvas, Image as Picture, ImageFormat, Skia } from '@shopify/react-native-skia'
import { byteLength } from 'base64-js'
import * as ImagePicker from 'expo-image-picker'
import { MAX_IMAGE_BYTES, type MobileTerminal } from '@adar/mobile-protocol'
import { checkNewPath } from '@adar/core'
import { Hint, Label, fill, inset, row } from '../components/ui'
import { transfer } from '../components/dialogs'
import { notify } from '../connection/session'
import { photoInfo } from './imageModel'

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

export async function chooseImage(target:string,current:()=>boolean) {
  const selection=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsMultipleSelection:false,quality:.85,base64:true})
  if (selection.canceled || !current()) return
  const asset=selection.assets[0]
  if (!asset || asset.width*asset.height>16_777_216) { notify('Elige una imagen de hasta 16 megapíxeles.');return }
  const data=await imageData(asset)
  if (!current()) return
  if (!data || data.length>5_600_000 || byteLength(data)>MAX_IMAGE_BYTES) { notify('Elige una imagen de hasta 4 MB.');return }
  const format=data.startsWith('/9j/')?'JPEG':data.startsWith('iVBORw0KGgo')?'PNG':undefined
  const image=format && Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(data))
  if (!format || !image || image.width()*image.height()>16_777_216) { notify('No se pudo leer la imagen. Elige un PNG o JPEG.');return }
  const suggested=(asset.fileName??'').replace(/[\/\\\p{Cc}\p{Cf}]/gu,'-').trim()
  const file=!suggested || suggested.length>200 || checkNewPath(suggested) ? 'captura.'+(format==='PNG'?'png':'jpg'):suggested
  const meta=pictureLabel({format,bytes:byteLength(data)})
  const approved=await transfer('Enviar una captura al Mac',<View style={[inset,{gap:14}]}>
    <View style={row}>
      <Canvas style={{width:84,height:84,backgroundColor:'#DFDFDF',borderRadius:10}}>
        <Picture image={image} x={2} y={2} width={80} height={80} fit="contain"/>
      </Canvas>
      <View style={fill}><Label medium>{file}</Label>
        <Hint>De este dispositivo · {photoInfo({width:image.width(),height:image.height()})}</Hint>
        <Hint>Copia para el Mac · {meta}</Hint></View>
    </View>
    <View><Hint>Sesión del agente</Hint><Label size={15}>{target}</Label></View>
    <View><Hint>Destino en el Mac</Hint><Label size={15}>Adar / mobile / attachments · temporal</Label></View>
    <Hint>Se añadirá la ruta al borrador. Podrás quitarla antes de preparar el mensaje. El agente puede pedir permiso para leerla cuando pulses Intro.</Hint>
  </View>,'Añadir al borrador')
  if (approved && current()) return {file,data,meta}
}
