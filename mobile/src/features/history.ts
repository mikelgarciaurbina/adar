import { useInfiniteQuery } from '@tanstack/react-query'
import { cache, read, readOptions, useOnline, useLink } from '../connection/session'
import { Problem } from '../connection/transport'
import type { Log } from './graphModel'

export function useHistory(project:string, options:Omit<Log,'kind'|'limit'|'skip'> = {}, enabled=true, limit=180) {
  useOnline()
  const epoch = useLink(s => s.epoch)
  const query = { kind:'log' as const, skip:0, limit, ...options }
  const opts = readOptions(project,query,enabled)
  return useInfiniteQuery({
    enabled:opts.enabled, queryKey:[...opts.queryKey,options.history || options.range ? 'pinnedPages':'pages'], initialPageParam:0,
    staleTime:options.history || options.range ? Infinity : 8_000,
    queryFn:async ({signal,pageParam}) => {
      try { return await read(project,{ ...query,skip:pageParam },signal,epoch) }
      catch (err) {
        if (err instanceof Problem && err.code==='STALE' && options.history) {
          void cache.invalidateQueries({queryKey:opts.queryKey.slice(0,3),
            predicate:q=>(q.queryKey[3] as {kind?:string})?.kind==='workspace'})
        }
        throw err
      }
    },
    getNextPageParam:(last,_all,skip) => last.hasMore && last.commits.length ? skip+last.commits.length : undefined
  })
}
