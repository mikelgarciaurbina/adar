// Minimal GitHub API client (api.github.com, or a GitHub Enterprise server's /api): GraphQL for reading
// pull requests, REST for creating and merging them. Failures become AdarErrors with GitHub's own explanation.

import { AdarError } from '@shared/errors'
import { GITHUB_API, githubErrorMessage } from '@shared/hosting'
import { ApiClient, type FetchFn } from './http'

export type { FetchFn } from './http'

export class GithubClient {
  private readonly api: ApiClient

  constructor(
    fetchFn: FetchFn,
    token: string,
    userAgent: string,
    /** Called when GitHub rejects the credentials (revoked token, gh signed out). */
    onUnauthorized: () => void = () => undefined,
    base: string = GITHUB_API,
    /** REST paths' prefix: '' on api.github.com, '/v3' under a GitHub Enterprise server's /api (GraphQL is /api/graphql there). */
    private readonly restPrefix = ''
  ) {
    this.api = new ApiClient({
      fetch: fetchFn,
      base,
      auth: `Bearer ${token}`,
      userAgent,
      service: 'GitHub',
      errorMessage: githubErrorMessage,
      onUnauthorized,
      accept: 'application/vnd.github+json',
      headers: { 'X-GitHub-Api-Version': '2022-11-28' }
    })
  }

  /** REST call; `apiPath` starts with "/" and is built from validated parts only. */
  async rest(method: 'GET' | 'POST' | 'PUT', apiPath: string, body?: unknown): Promise<unknown> {
    return this.api.json(method, `${this.restPrefix}${apiPath}`, body)
  }

  /** A picture on GitHub Enterprise's own host, with the sign-in (see ApiClient.image). */
  image(url: string): Promise<string | null> {
    return this.api.image(url)
  }

  async graphql(query: string, variables: Record<string, unknown>): Promise<unknown> {
    const res = (await this.api.json('POST', '/graphql', { query, variables })) as { data?: unknown; errors?: unknown }
    if (Array.isArray(res?.errors) && res.errors.length) {
      const message = githubErrorMessage({ errors: res.errors }, 'GitHub could not answer')
      const notFound = res.errors.some((e) => typeof e === 'object' && e !== null && (e as { type?: unknown }).type === 'NOT_FOUND')
      if (!res.data || notFound) throw new AdarError({ message: `GitHub: ${message}`, code: notFound ? 'NOT_FOUND' : 'UNKNOWN' })
    }
    // GraphQL uses POST even for reads. HTTP 200 alone tells us nothing about the result.
    if (!res?.data || typeof res.data !== 'object' || Array.isArray(res.data) || !Object.keys(res.data).length) {
      throw new AdarError({ message: 'GitHub returned an incomplete answer. Try loading it again.', code: 'NETWORK' })
    }
    return res.data
  }

  /** A GraphQL change: any error GitHub reports fails it (a query may answer in part, a change may not). */
  async mutate(query: string, variables: Record<string, unknown>): Promise<unknown> {
    const res = (await this.api.json('POST', '/graphql', { query, variables })) as { data?: unknown; errors?: unknown }
    if (Array.isArray(res?.errors) && res.errors.length) {
      throw new AdarError({ message: `GitHub: ${githubErrorMessage({ errors: res.errors }, 'GitHub refused the change')}`, code: 'UNKNOWN' })
    }
    if (!res?.data || typeof res.data !== 'object' || Array.isArray(res.data) || !Object.values(res.data).some((value) => value != null)) {
      throw new AdarError({ message: 'GitHub did not confirm the change. Check the pull request before trying again.', code: 'NETWORK' })
    }
    return res.data
  }
}
