import { useEffect, useState } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { profiles } from '@mobile/connection/vault'
import { useLink } from '@mobile/connection/session'
import { Busy, Empty, Button } from '@mobile/components/ui'
import { Accounts } from '@mobile/features/pairing'
import type { Identity } from '@mobile/connection/transport'

export default function Index() {
  const { picker } = useLocalSearchParams<{picker?:string}>()
  const [retry, again] = useState(0)
  const [list, set] = useState<Identity[]>()
  const [failed, fail] = useState(false)
  const reason = useLink(s => s.reason)
  useEffect(() => {
    let current = true
    void profiles().then(saved => {
      if (!current) return
      if (!picker && saved.last && saved.list.find(m => m.id === saved.last)) router.replace('/mac/' + saved.last)
      else if (!saved.list.length && !reason) router.replace('/link')
      else set(saved.list)
    }, () => {if (current) fail(true)})
    return () => { current = false }
  }, [reason,picker,retry])
  if (failed) return <Empty title="Desbloquea el dispositivo" note="No se ha podido acceder a las claves de tus equipos.">
    <Button onPress={() => {fail(false);again(i=>i+1)}}>Volver a intentar</Button></Empty>
  if (!list) return <Busy />
  return <View style={{ flex: 1 }}><Accounts list={list} set={set} reason={reason} /></View>
}
