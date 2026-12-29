import assert from 'node:assert/strict'
import test from 'node:test'
import { expo } from '../app.json'

test('both mobile targets use the Adar identity and support tablets',()=>{
  assert.equal(expo.ios.bundleIdentifier,'com.overlayon.adar')
  assert.equal(expo.android.package,expo.ios.bundleIdentifier)
  assert.equal(expo.ios.supportsTablet,true)
  assert.equal(expo.orientation,'default')
})

test('camera access is for QR scanning and the client does not ask for a microphone or broad file access',()=>{
  assert.equal(expo.android.allowBackup,false)
  for (const permission of ['RECORD_AUDIO','READ_EXTERNAL_STORAGE','WRITE_EXTERNAL_STORAGE','READ_MEDIA_IMAGES','SYSTEM_ALERT_WINDOW'])
    assert.ok(expo.android.blockedPermissions.includes('android.permission.'+permission))
  for (const name of ['expo-camera','expo-image-picker']) {
    const plugin=expo.plugins.find(p=>Array.isArray(p) && p[0]===name)
    assert.ok(Array.isArray(plugin))
    const config=plugin[1]
    assert.ok(typeof config==='object' && 'microphonePermission' in config)
    assert.equal(config.microphonePermission,false)
    if (name==='expo-camera') assert.ok('recordAudioAndroid' in config && config.recordAudioAndroid===false)
  }
  assert.ok(!('NSMicrophoneUsageDescription' in expo.ios.infoPlist))
})
