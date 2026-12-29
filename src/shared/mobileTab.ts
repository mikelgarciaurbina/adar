// Private IPC between Electron main and the desktop page. Never accepted
// from HTTP, the menu bar, an embedded page or a mobile client.
import { z } from 'zod'
export const tabState=z.object({open:z.boolean(),busy:z.boolean(),edits:z.string().array(),commitDraft:z.boolean()})
export const tabReply=z.discriminatedUnion('type',[
  z.strictObject({id:z.uuid(),type:z.literal('inspect'),state:tabState}),
  z.strictObject({id:z.uuid(),type:z.literal('authorize')}),
  z.strictObject({id:z.uuid(),type:z.literal('result'),done:z.boolean()})
])
export type TabReply=z.infer<typeof tabReply>
export type TabState=z.infer<typeof tabState>
