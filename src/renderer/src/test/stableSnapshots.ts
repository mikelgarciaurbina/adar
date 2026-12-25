import React from 'react'

// A static render reads a store once, so it never shows what blanks the real window: a selector that answers with a new object each time makes React render forever.
const read = React.useSyncExternalStore

React.useSyncExternalStore = (subscribe, getSnapshot, getServerSnapshot) => {
  for (const get of [getSnapshot, getServerSnapshot]) {
    if (get && !Object.is(get(), get())) throw new Error(`A store selector returns a new value each time it is read: ${JSON.stringify(get())?.slice(0, 200)}`)
  }
  return read(subscribe, getSnapshot, getServerSnapshot)
}
