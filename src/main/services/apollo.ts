import { request as httpsRequest } from 'node:https'
import type { StreamingApp, StreamingClient, StreamingOtp, StreamingStatus } from '@shared/types'
import type { Logger } from './logger'

/**
 * Apollo (the Sunshine fork for Moonlight and Artemis) runs its own web API on
 * https://localhost:<base port + 1>. Streamline drives that API instead of
 * re-implementing streaming: Apollo keeps the capture, encoders, virtual
 * display and pairing, and this panel is just another front end for them.
 *
 * Two things about that API shape this file:
 * - Its certificate is self-signed, so it can't be verified. Requests only
 *   ever go to 127.0.0.1, never to another machine.
 * - Apollo keeps a single session cookie. Signing in here signs its own
 *   browser page out (and the other way round); Streamline signs in again
 *   by itself when that happens.
 */

export const DEFAULT_APOLLO_PORT = 47990

export interface SavedApolloLogin {
  port: number
  username: string
  /** The password encrypted with Windows' per-user data protection, base64. */
  password: string
}

export interface ApolloResponse {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

export type ApolloTransport = (options: {
  port: number
  method: 'GET' | 'POST'
  path: string
  cookie?: string
  body?: unknown
}) => Promise<ApolloResponse>

export interface ApolloDeps {
  logger: Logger
  saved: () => SavedApolloLogin | null
  save: (login: SavedApolloLogin | null) => void
  encrypt: (plain: string) => string
  decrypt: (cipher: string) => string
  transport?: ApolloTransport
}

/** Real transport: loopback HTTPS with Apollo's self-signed certificate. */
export const loopbackTransport: ApolloTransport = ({ port, method, path, cookie, body }) =>
  new Promise((resolve, reject) => {
    const payload = method === 'POST' ? JSON.stringify(body ?? {}) : undefined
    const req = httpsRequest(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        // Self-signed by Apollo on this PC; the host is pinned to loopback above.
        rejectUnauthorized: false,
        timeout: 4000,
        headers: {
          Accept: 'application/json',
          ...(payload !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(cookie ? { Cookie: `auth=${cookie}` } : {})
        }
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') })
        )
      }
    )
    req.on('timeout', () => req.destroy(new Error('Apollo did not answer in time.')))
    req.on('error', reject)
    if (payload !== undefined) req.write(payload)
    req.end()
  })

export function cookieFrom(headers: ApolloResponse['headers']): string | null {
  const raw = headers['set-cookie']
  const list = Array.isArray(raw) ? raw : raw ? [raw] : []
  for (const entry of list) {
    const match = /(?:^|;\s*)auth=([^;]+)/.exec(entry)
    if (match) return match[1]
  }
  return null
}

function parseJson(body: string): Record<string, unknown> {
  try {
    const value = JSON.parse(body) as unknown
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function parseApps(body: Record<string, unknown>): { apps: StreamingApp[]; hostName: string | null } {
  const current = typeof body['current_app'] === 'string' ? body['current_app'] : ''
  const list = Array.isArray(body['apps']) ? (body['apps'] as Array<Record<string, unknown>>) : []
  const apps = list
    .filter((app) => typeof app?.['uuid'] === 'string' && typeof app?.['name'] === 'string')
    .map((app) => ({ uuid: app['uuid'] as string, name: app['name'] as string, running: !!current && app['uuid'] === current }))
  return { apps, hostName: typeof body['host_name'] === 'string' ? body['host_name'] : null }
}

export function parseClients(body: Record<string, unknown>): StreamingClient[] {
  const list = Array.isArray(body['named_certs']) ? (body['named_certs'] as Array<Record<string, unknown>>) : []
  return list
    .filter((client) => typeof client?.['uuid'] === 'string')
    .map((client) => ({
      uuid: client['uuid'] as string,
      name: typeof client['name'] === 'string' && client['name'] ? (client['name'] as string) : 'Unnamed device',
      connected: client['connected'] === true,
      displayMode: typeof client['display_mode'] === 'string' ? (client['display_mode'] as string) : '',
      alwaysUseVirtualDisplay: client['always_use_virtual_display'] === true
    }))
}

class ApolloError extends Error {}

/** Apollo's own page signed in after Streamline did, which ended Streamline's session. */
class SessionTakenError extends ApolloError {
  constructor() {
    super('Apollo is signed in from its own page right now.')
  }
}

export class ApolloService {
  private cookie: string | null = null
  private readonly transport: ApolloTransport
  private readonly deps: ApolloDeps

  constructor(deps: ApolloDeps) {
    this.deps = deps
    this.transport = deps.transport ?? loopbackTransport
  }

  get port(): number {
    return this.deps.saved()?.port ?? DEFAULT_APOLLO_PORT
  }

  /** Sign in with the saved login; true if Apollo accepted it. */
  private async login(login: SavedApolloLogin, password?: string): Promise<boolean> {
    const res = await this.transport({
      port: login.port,
      method: 'POST',
      path: '/api/login',
      body: { username: login.username, password: password ?? this.deps.decrypt(login.password) }
    })
    if (res.status === 200) {
      this.cookie = cookieFrom(res.headers)
      return this.cookie !== null
    }
    this.cookie = null
    return false
  }

  /** One API call, signing in again once if Apollo dropped the session. */
  private async call(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    relogin = true
  ): Promise<Record<string, unknown>> {
    const login = this.deps.saved()
    if (!login) throw new ApolloError('Sign in to Apollo first.')
    if (!this.cookie && (!relogin || !(await this.login(login)))) throw new SessionTakenError()
    let res = await this.transport({ port: login.port, method, path, cookie: this.cookie ?? undefined, body })
    if (res.status === 401 || (res.status >= 300 && res.status < 400)) {
      this.cookie = null
      // A background refresh never takes the session back from Apollo's own page.
      if (!relogin) throw new SessionTakenError()
      if (!(await this.login(login))) throw new ApolloError('Apollo rejected the saved sign-in.')
      res = await this.transport({ port: login.port, method, path, cookie: this.cookie ?? undefined, body })
    }
    const parsed = parseJson(res.body)
    if (res.status !== 200) {
      const message = typeof parsed['error'] === 'string' ? parsed['error'] : `Apollo answered ${res.status}.`
      throw new ApolloError(message)
    }
    if (parsed['status'] === false) throw new ApolloError('Apollo could not do that.')
    return parsed
  }

  /**
   * `passive` is the page's periodic refresh: it reports a lost session
   * instead of signing in again, so it never fights Apollo's own page.
   */
  async status(passive = false): Promise<StreamingStatus> {
    const login = this.deps.saved()
    const base: StreamingStatus = {
      reachable: false,
      needsSetup: false,
      signedIn: false,
      username: login?.username ?? null,
      port: login?.port ?? DEFAULT_APOLLO_PORT,
      hostName: null,
      apps: [],
      clients: [],
      sessionTaken: false,
      error: null
    }
    // Any answer means Apollo is running; a redirect to /welcome means no web login was set up yet.
    try {
      const probe = await this.transport({ port: base.port, method: 'GET', path: '/api/apps' })
      base.reachable = true
      const location = String(probe.headers['location'] ?? '')
      if (probe.status >= 300 && probe.status < 400 && location.includes('welcome')) {
        base.needsSetup = true
        return base
      }
    } catch {
      return base
    }
    if (!login) return base
    try {
      const apps = await this.call('GET', '/api/apps', undefined, !passive)
      const clients = await this.call('GET', '/api/clients/list', undefined, !passive)
      const parsedApps = parseApps(apps)
      return { ...base, signedIn: true, hostName: parsedApps.hostName, apps: parsedApps.apps, clients: parseClients(clients) }
    } catch (error) {
      return {
        ...base,
        sessionTaken: error instanceof SessionTakenError,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  }

  async signIn(username: string, password: string, port: number = DEFAULT_APOLLO_PORT): Promise<StreamingStatus> {
    const user = String(username ?? '').trim()
    const pass = String(password ?? '')
    const portNumber = Number(port)
    if (!user || !pass) throw new Error('Enter the username and password you use for Apollo’s web page.')
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) throw new Error('That port is not valid.')
    const login: SavedApolloLogin = { port: portNumber, username: user, password: this.deps.encrypt(pass) }
    let accepted: boolean
    try {
      accepted = await this.login(login, pass)
    } catch {
      throw new Error(`Apollo isn't answering on port ${portNumber}. Is it installed and running?`)
    }
    if (!accepted) throw new Error('Apollo rejected that username or password.')
    this.deps.save(login)
    this.deps.logger.info('streaming', `signed in to Apollo on port ${portNumber}`)
    return this.status()
  }

  signOut(): Promise<StreamingStatus> {
    this.cookie = null
    this.deps.save(null)
    return this.status()
  }

  async launch(uuid: string): Promise<StreamingStatus> {
    await this.call('POST', '/api/apps/launch', { uuid: requireId(uuid) })
    return this.status()
  }

  async closeApp(): Promise<StreamingStatus> {
    await this.call('POST', '/api/apps/close', {})
    return this.status()
  }

  async pair(pin: string, name: string): Promise<StreamingStatus> {
    const code = String(pin ?? '').trim()
    if (!/^\d{4}$/.test(code)) throw new Error('Enter the 4-digit PIN that Moonlight shows.')
    const label = String(name ?? '').trim().slice(0, 64) || 'Moonlight device'
    const result = await this.call('POST', '/api/pin', { pin: code, name: label })
    if (result['status'] !== true) throw new Error('Pairing failed. Check the PIN and try again.')
    return this.status()
  }

  async otp(passphrase: string, deviceName: string): Promise<StreamingOtp> {
    const phrase = String(passphrase ?? '')
    if (phrase.length < 4) throw new Error('Use a passphrase of at least 4 characters.')
    const result = await this.call('POST', '/api/otp', { passphrase: phrase, deviceName: String(deviceName ?? '').slice(0, 64) })
    return {
      otp: String(result['otp'] ?? ''),
      ip: String(result['ip'] ?? ''),
      hostName: String(result['name'] ?? '')
    }
  }

  async disconnect(uuid: string): Promise<StreamingStatus> {
    await this.call('POST', '/api/clients/disconnect', { uuid: requireId(uuid) })
    return this.status()
  }

  async unpair(uuid: string): Promise<StreamingStatus> {
    await this.call('POST', '/api/clients/unpair', { uuid: requireId(uuid) })
    return this.status()
  }

  async restart(): Promise<StreamingStatus> {
    // Apollo drops the connection while it restarts, so a failed answer is expected.
    await this.call('POST', '/api/restart', {}).catch(() => undefined)
    this.cookie = null
    return this.status()
  }

  /** Apollo's own page, for settings this panel doesn't cover. */
  get pageUrl(): string {
    return `https://localhost:${this.port}/`
  }
}

function requireId(uuid: string): string {
  const id = String(uuid ?? '')
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new Error('Unknown item.')
  return id
}
