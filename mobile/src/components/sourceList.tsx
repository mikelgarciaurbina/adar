import { useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { FlatList, VirtualizedList } from 'react-native'
import { useNavigation } from '../stores/navigation'
import { useSize } from '../theme'
import { fill } from './ui'

// A wrapped line can be taller than a whole screen. Render the desired line
// first, then prepend measured batches while native scrolling keeps it in
// place. Prepending more than the first render window creates an estimated
// spacer above the anchor and loses the line as that estimate changes.
const batch=40
const follow={minIndexForVisible:0}
type Row<T>={item:T;index:number}
type Lines<T>={rows:T[];first:number}
function count<T>({rows,first}:Lines<T>) {return rows.length-first}
function read<T>({rows,first}:Lines<T>,i:number):Row<T> {return {item:rows[first+i],index:first+i}}
function key<T>(v:Row<T>) {return String(v.index)}
type Layout={index:number;offset:number;length:number}

export function SourceList<T>({rows,start,width,render,visible,layout,drag}:{
  rows:T[];start:number;width?:number;render:(row:Row<T>)=>ReactElement
  visible:(rows:Row<T>[])=>void; layout?:(i:number)=>Layout; drag?:()=>void
}) {
  const [initial]=useState(()=>Math.max(0,Math.min(rows.length-1,start)))
  const [first,prepend]=useState(layout?0:initial)
  const current=useRef(visible)
  useLayoutEffect(()=>{current.current=visible})
  const [changed]=useState(()=>({viewableItems}:{viewableItems:{item:Row<T>}[]})=>{
    if (viewableItems.length) current.current(viewableItems.map(v=>v.item))
  })
  return <VirtualizedList style={{width,flex:1}} data={{rows,first}} getItemCount={count} getItem={read}
    keyExtractor={key} renderItem={({item})=>render(item)} onViewableItemsChanged={changed}
    initialScrollIndex={layout && initial ? initial:undefined} getItemLayout={layout?(_,i)=>layout(i):undefined}
    onScrollBeginDrag={drag} onStartReachedThreshold={2}
    onStartReached={first?()=>prepend(Math.max(0,first-batch)):undefined}
    initialNumToRender={batch} windowSize={9} maintainVisibleContentPosition={layout?undefined:follow}
    removeClippedSubviews={false}/>
}

// A page with a list which can be very long, instead of a Scroll. Only the
// rows near the screen are drawn. The header and the footer always are: a
// field in them keeps its text and the keyboard while the list moves.
export type Piece={key:string;view:()=>ReactElement}
export function LongList({id,rows,header,footer,top}:{
  id:string;rows:Piece[];header?:ReactElement;footer?:ReactElement;top?:number
}) {
  const {h}=useSize()
  const {positions}=useNavigation.getState()
  const [y]=useState(()=>positions[id]??0)
  return <FlatList style={fill} data={rows} keyExtractor={r=>r.key} renderItem={({item})=>item.view()}
    ListHeaderComponent={header} ListFooterComponent={footer} contentContainerStyle={{paddingTop:top,paddingBottom:26}}
    contentOffset={{x:0,y}} onScroll={e=>{positions[id]=e.nativeEvent.contentOffset.y}} scrollEventThrottle={100}
    // The place to come back to must be in the first drawing.
    initialNumToRender={Math.ceil((y+h)/44)} windowSize={9} removeClippedSubviews={false}
    keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets/>
}
