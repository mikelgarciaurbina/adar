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
    }).catch(() => { if (alive) authError('Unlock your device and come back.') })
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
      catch { Alert.alert('The connection was closed','Could not save which Mac you used last. Check your device’s storage.') }
      router.replace({pathname:'/',params:{picker:'1'}})
    }
    const {all,messages}=useBuffers.getState()
    if (Object.values(all).some(f=>f.original!==f.text || f.merge) || Object.values(messages).some(Boolean)) {
      Alert.alert('Disconnect?', 'Unsaved edits and drafts in memory will be lost.', [
        {text:'Cancel',style:'cancel'},{text:'Disconnect',style:'destructive',onPress:()=>void exit()}
      ])
    } else void exit()
  }
  async function unlock() {
    if (opening) return
    setOpening(true)
    try {
      const value = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Adar', cancelLabel: 'Cancel', fallbackLabel: 'Use passcode' })
      const current=useLink.getState()
      if (current.status!=='locked' || current.identity!==identity || identity?.id!==id) return
      if (value.success) { authError(''); foreground(true) }
      else authError(value.error==='not_enrolled' || value.error==='passcode_not_set'
        ? 'Set up a passcode or biometrics in your device’s settings to unlock Adar.'
        : 'Could not unlock. Try again.')
    } catch {authError('Check your device’s lock and try again.')}
    finally {setOpening(false)}
  }
  if (status === 'locked') return <Empty icon={Fingerprint} title="Adar is locked" note={auth || 'Verify your identity on this device.'}>
    <Button variant="main" busy={opening} onPress={unlock}>Unlock</Button>
    <Button variant="quiet" onPress={leave}>Disconnect</Button>
  </Empty>
  if (status === 'revoked' || status === 'incompatible' || status === 'unverified') return <Empty icon={ShieldOff}
    title={status === 'revoked' ? 'Access revoked' : status === 'unverified' ? 'Could not verify the Mac' : 'Update Adar'} note={reason}>
    {status!=='revoked' && <Button variant="main" onPress={reconnect}>Check again</Button>}
    <Button variant={status==='revoked'?'main':'quiet'} onPress={leave}>Back to your Macs</Button>
  </Empty>
  if (data && identity?.id === id && data.deviceId === id) return <WorkspaceApp key={contentEpoch} data={data} />
  if (status === 'lost' || auth) return <Empty title={auth || 'Your Mac cannot be reached'} icon={Laptop}
    note={reason || ('Check Tailscale, the connection of ' + (identity?.mac ?? 'your Mac') + ' and that Adar is still open. The Mac must be awake.')}>
    <Button variant="main" icon={RefreshCw} onPress={()=>{
      if (auth || identity?.id!==id) {authError('');again(i=>i+1)}
      else return reconnect()
    }}>Reconnect</Button>
    <Button variant="quiet" onPress={leave}>Choose another Mac</Button>
  </Empty>
  return <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 14), paddingHorizontal: 24 }}>
    <Busy label={'Connecting to ' + (identity?.mac ?? 'the Mac') + '…'} />
    {delayed && <Hint>Check that both devices are on Tailscale, the Mac is awake and Adar is still open.</Hint>}
    <Button variant="quiet" onPress={leave}>Cancel</Button>
  </View>
}
