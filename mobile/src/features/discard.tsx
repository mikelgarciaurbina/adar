import { View } from 'react-native'
import type { Project } from '@adar/mobile-protocol'
import { confirm } from '../components/dialogs'
import { Hint, Label, inset } from '../components/ui'
import { useTheme } from '../theme'
import { discardMessage, type Cell, type Diff, type Line } from './diffModel'
import { modeChange } from './diffLocation'
import { projectLabel } from './projects'

function Preview({data,cells}:{data:Diff;cells:Cell[]}) {
  const t=useTheme()
  const lines:Line[]=[]
  const limited=data.binary || data.tooLarge || data.encodingLossy
  if (cells.length) for (const cell of cells.slice(0,21)) lines.push(cell.line)
  else outer: for (const hunk of data.hunks) for (const line of hunk.lines) {
    if (line.type!=='context') lines.push(line)
    if (lines.length>20) break outer
  }
  const clipped=lines.length>20 || lines.some(l=>l.content.length>180)
  return <View style={[inset,{gap:3}]}>
    {!cells.length && !!modeChange(data) && <Hint color={t.warn}>{modeChange(data)}</Hint>}
    {limited ? <Hint color={t.warn}>No se puede mostrar todo el contenido. Compruébalo en el Mac antes de descartar.</Hint> : <>
      {!!lines.length && <Hint>Se quitarán las líneas con + y se recuperarán las líneas con −.</Hint>}
      {lines.slice(0,20).map((line,i)=><Label key={i} size={13} mono color={line.type==='del'?t.good:t.bad}>
        {(line.type==='del'?'− '+line.oldLine:'+ '+line.newLine)+'  '+line.content.slice(0,180)+(line.content.length>180?'…':'')+
          (line.noNewline?' · sin salto final':line.crlf?' · CRLF':'')}
      </Label>)}
      {!lines.length && <Hint>El cambio afecta al archivo completo.</Hint>}
      {clipped && <Hint color={t.warn}>Vista previa parcial. El cambio afectará a toda la selección indicada.</Hint>}
    </>}
  </View>
}
export function reviewDiscard(p:Project,data:Diff,cells:Cell[]=[]) {
  return confirm('Descartar cambios',projectLabel(p)+'\n'+discardMessage(data.path,data.status,cells.length),
    'Descartar',true,<Preview data={data} cells={cells}/>)
}
