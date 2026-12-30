import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import { useBuffers } from '@mobile/stores/buffers'
import { router, useLocalSearchParams } from 'expo-router'
import * as LocalAuthentication from 'expo-local-authentication'
import { useShallow } from 'zustand/react/shallow'
import { Fingerprint, Laptop, RefreshCw, ShieldOff } from '../../src/components/icons'
import { profiles } from '@mobile/connection/vault'
import { Busy, Button, Empty, Hint } from '@mobile/components/ui'
import { disconnect, foreground, initialize, reconnect, useLink } from '@mobile/connection/session'
import { useSize } from '@mobile/theme'
import { WorkspaceApp } from '@mobile/features/workspace'

export default function Computer() {
  const { id } = useLocalSearchParams<{ id: string }>()
  // Notices, jobs and their progress change often and are not shown here.
  const { status, data, identity, reason, contentEpoch } = useLink(useShallow(
    ({ status, data, identity, reason, contentEpoch }) => ({ status, data, identity, reason, contentEpoch })))
  const [delayed, delay] = useState(false)
  const [auth, authError] = useState('')
  const [opening, setOpening] = useState(false)
  const [retry, again] = useState(0)
  const { insets } = useSize()
  useEffect(() => {
    let alive = true
    void profiles().then(async saved => {
      if (!alive) return
      const record = saved.list.find(item => item.id === id)
      if (!record || saved.last !== id) { router.replace('/'); return }
      await initialize(record)
    }).catch(() => { if (alive) authError('Desbloquea el dispositivo y vuelve a entrar.') })
    return () => { alive = false }
  }, [id,retry])
  useEffect(() => {
    delay(false)
    const timeout = setTimeout(() => delay(true), 5000)
    return () => clearTimeout(timeout)
  }, [status])
  const leave = () => {
    const exit=async()=>{
      try { await disconnect() }
      catch { Alert.alert('Se cerró la conexión','No se pudo guardar la preferencia del último equipo. Comprueba el almacenamiento del dispositivo.') }
      router.replace({pathname:'/',params:{picker:'1'}})
    }
    const {all,messages}=useBuffers.getState()
    if (Object.values(all).some(f=>f.original!==f.text || f.merge) || Object.values(messages).some(Boolean)) {
      Alert.alert('¿Desconectar?', 'Las ediciones sin guardar y los borradores en memoria se perderán.', [
        {text:'Cancelar',style:'cancel'},{text:'Desconectar',style:'destructive',onPress:()=>void exit()}
      ])
    } else void exit()
  }
  async function unlock() {
    if (opening) return
    setOpening(true)
    try {
      const value = await LocalAuthentication.authenticateAsync({ promptMessage: 'Desbloquear Adar', cancelLabel: 'Cancelar', fallbackLabel: 'Usar código' })
      const current=useLink.getState()
      if (current.status!=='locked' || current.identity!==identity || identity?.id!==id) return
      if (value.success) { authError(''); foreground(true) }
      else authError(value.error==='not_enrolled' || value.error==='passcode_not_set'
        ? 'Configura un código o la biometría en los ajustes del dispositivo para poder desbloquear Adar.'
        : 'No se pudo desbloquear. Inténtalo otra vez.')
    } catch {authError('Comprueba el bloqueo del dispositivo y vuelve a intentarlo.')}
    finally {setOpening(false)}
  }
  if (status === 'locked') return <Empty icon={Fingerprint} title="Adar está bloqueado" note={auth || 'Verifica tu identidad en este dispositivo.'}>
    <Button variant="main" busy={opening} onPress={unlock}>Desbloquear</Button>
    <Button variant="quiet" onPress={leave}>Desconectar</Button>
  </Empty>
  if (status === 'revoked' || status === 'incompatible' || status === 'unverified') return <Empty icon={ShieldOff}
    title={status === 'revoked' ? 'Acceso revocado' : status === 'unverified' ? 'No se ha podido verificar el Mac' : 'Actualiza Adar'} note={reason}>
    {status!=='revoked' && <Button variant="main" onPress={reconnect}>Comprobar de nuevo</Button>}
    <Button variant={status==='revoked'?'main':'quiet'} onPress={leave}>Volver a tus equipos</Button>
  </Empty>
  if (data && identity?.id === id && data.deviceId === id) return <WorkspaceApp key={contentEpoch} data={data} />
  if (status === 'lost' || auth) return <Empty title={auth || 'No podemos contactar con tu Mac'} icon={Laptop}
    note={reason || ('Comprueba Tailscale, la conexión de ' + (identity?.mac ?? 'tu Mac') + ' y que Adar sigue abierto. El Mac debe estar despierto.')}>
    <Button variant="main" icon={RefreshCw} onPress={()=>{
      if (auth || identity?.id!==id) {authError('');again(i=>i+1)}
      else return reconnect()
    }}>Reconectar</Button>
    <Button variant="quiet" onPress={leave}>Elegir otro equipo</Button>
  </Empty>
  return <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 14), paddingHorizontal: 24 }}>
    <Busy label={'Conectando con ' + (identity?.mac ?? 'el Mac') + '…'} />
    {delayed && <Hint>Comprueba que ambos dispositivos están en Tailscale, el Mac está despierto y Adar sigue abierto.</Hint>}
    <Button variant="quiet" onPress={leave}>Cancelar</Button>
  </View>
}
