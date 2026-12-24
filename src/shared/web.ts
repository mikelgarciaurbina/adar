/** In memory only (no `persist:`): nothing a page keeps outlives Adar. */
export const WEB_PARTITION = 'adar-web'

export function isWebUrl(url: unknown): url is string {
  return typeof url === 'string' && URL.canParse(url) && /^https?:$/.test(new URL(url).protocol)
}

/** Something a page asked for that Adar leaves to the browser; `page` is its webContents id. */
export interface WebRefusal {
  type: 'web-refused'
  page: number
  what: 'download' | 'window'
  url: string
}
