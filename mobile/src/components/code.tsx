import { memo, useMemo } from 'react'
import { Text } from 'react-native'
import { syntaxInk, useTheme } from '../theme'
import { changedRanges, pieces, type LineStyle } from '../features/syntax'

export const parseCode:typeof import('../generated/lex').lex=(path,text)=>require('../generated/lex').lex(path,text)

// Nested Text spans preserve the host row's baseline, selection and wrapping.
export const Code = memo(function Code({value,index,styleFor,peer,old=false}:{
  value:string;index:number;styleFor:LineStyle;peer?:string;old?:boolean
}) {
  const theme=useTheme()
  const parts=useMemo(()=>pieces(value,styleFor(index,old),changedRanges(value,peer,old)),[value,index,styleFor,peer,old])
  if (!value) return ' '
  return parts.map(({value,color,changed},i)=>color || changed ?
    <Text key={i} style={{color:color?syntaxInk(theme,changed)[color]:theme.text,backgroundColor:changed?(old?theme.bad:theme.good)+'42':undefined}}>{value}</Text> : value)
})
