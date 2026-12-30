import { createPrivateKey, generateKeyPairSync, X509Certificate } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isIPv4 } from 'node:net'
import type { SecretBox } from '../hosting/auth'
import { hash } from './access'

export type Identity={cert:string;key:string;pin:string;expires:number}
/** `later`: the identity cannot be read at the moment, which says nothing against
 * it. Anything else needs the user: it is missing, or is not this Mac's. */
export class IdentityError extends Error {
  constructor(message:string,readonly later=false) { super(message) }
}

// Apple limits server certificate lifetimes even when SecTrust has a private
// anchor. Leave room below 825 days. Renewal is an explicit new pairing.
const LEAF_DAYS = 800

// A local leaf, never issued or logged by a public CA. The private key
// travels to the system tool through stdin, never argv or a plaintext file.
export function createIdentity(address:string):Identity {
  if (!isIPv4(address)) throw new IdentityError('Check your Tailscale IP.')
  const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
  const key=privateKey.export({format:'pem',type:'pkcs8'}).toString()
  const cert=execFileSync('/usr/bin/openssl',[
    'req','-new','-x509','-days',String(LEAF_DAYS),'-key','/dev/stdin','-sha256','-subj','/CN=Adar Mobile',
    '-addext','subjectAltName=IP:'+address,'-addext','extendedKeyUsage=serverAuth',
    '-addext','basicConstraints=critical,CA:FALSE'
  ],{input:key,encoding:'utf8',timeout:5000,env:{PATH:'/usr/bin:/bin'},stdio:['pipe','pipe','pipe']})
  const leaf = new X509Certificate(cert)
  return {cert,key,pin:hash(leaf.raw),expires:Date.parse(leaf.validTo)}
}

export function desktopIdentity(dir:string,address:string,box:SecretBox|undefined,linked:boolean,replace?:()=>void):Identity {
  if (!box?.available()) throw new Error('Unlock Keychain to use Adar Mobile.')
  const file=join(dir,'identity')
  let read=false
  try {
    if (!replace && existsSync(file)) {
      const saved=box.decrypt(readFileSync(file))
      read=true
      const {key,cert}=JSON.parse(saved)
      const leaf=new X509Certificate(cert)
      const expires=Date.parse(leaf.validTo)
      const created=Date.parse(leaf.validFrom)
      if (created>Date.now()) throw new IdentityError('Check the clock on this Mac before enabling mobile access.',true)
      if (expires<=Date.now() || expires-created>825*86_400_000)
        throw new IdentityError('The mobile certificate has expired or has an unsupported lifetime. Reset the identity and link again.')
      if (!leaf.ca && leaf.checkIP(address) && leaf.checkPrivateKey(createPrivateKey(key)) &&
        leaf.verify(leaf.publicKey)) return {cert,key,pin:hash(leaf.raw),expires}
      throw new IdentityError('The certificate no longer matches this Mac. Reset the mobile identity and link again.')
    }
    if (linked && !replace) throw new IdentityError('The Mac identity is missing. Reset it and link your devices again.')
    const identity=createIdentity(address)
    mkdirSync(dir,{recursive:true,mode:0o700})
    const tmp=file+'.'+identity.pin
    writeFileSync(tmp,box.encrypt(JSON.stringify(identity)),{mode:0o600,flag:'wx'})
    // Stage the sealed key first. A failed keychain operation must not revoke
    // working devices, and a failed revoke must not replace their certificate.
    try {
      if (replace) {
        try { replace() }
        catch { throw new IdentityError('Could not save revocations. The existing certificate has been kept.') }
      }
      renameSync(tmp,file)
    } catch (e) {
      try { unlinkSync(tmp) } catch { /* No plaintext is written. */ }
      if (replace && !(e instanceof IdentityError))
        throw new IdentityError('Access has been revoked. Could not install the new identity. Try resetting it again.')
      throw e
    }
    return identity
  } catch (e) {
    // Never log a subprocess error containing input or a keychain failure.
    if (e instanceof IdentityError) throw e
    throw new IdentityError('Unable to access the local certificate. Check Keychain before resetting the mobile identity.',!read)
  }
}
