// iOS asks before it hands over text copied in another app, and the app is
// inactive while it does. Keep the keyboard's control through that question
// only: never in the background, and never for longer than this.
export const PROMPT_MS=15_000
export interface AppStates {
  current:()=>string|null|undefined
  listen:(change:(state:string)=>void)=>()=>void
}
let asking:object|undefined
export const pasteAsking=(state:string)=>state==='inactive' && !!asking

export async function readClipboard(read:()=>Promise<string>,app:AppStates,release:()=>void,limit=PROMPT_MS) {
  const question=asking={}
  let wake=()=>{}
  // Whatever ends the question, the control does not outlive it unless the
  // app is in front again.
  function finish() {
    clearTimeout(timer)
    stop()
    if (asking===question) asking=undefined
    if (app.current()!=='active') release()
    wake()
  }
  const timer=setTimeout(finish,limit)
  const stop=app.listen(state=>{
    if (state==='active') wake()
    else if (state!=='inactive') finish()
  })
  try {
    const text=await read()
    // The text can arrive just before iOS says the app is active.
    if (asking===question && app.current()==='inactive') await new Promise<void>(resolve=>{wake=resolve})
    return text
  } finally { if (asking===question) finish() }
}
