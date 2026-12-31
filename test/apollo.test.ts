import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApolloService, cookieFrom, parseApps, parseClients } from '../src/main/services/apollo.ts'
import type { ApolloTransport, SavedApolloLogin } from '../src/main/services/apollo.ts'
import type { Logger } from '../src/main/services/logger.ts'

const logger = { info: () => undefined, warn: () => undefined, error: () => undefined } as unknown as Logger

/** A pretend Apollo with one session cookie, like the real one. */
function fakeApollo(options: { username?: string; password?: string } = {}) {
  const user = options.username ?? 'jer'
  const pass = options.password ?? 'secret'
  let session = ''
  let n = 0
  const calls: string[] = []
  const transport: ApolloTransport = async ({ method, path, cookie, body }) => {
    calls.push(`${method} ${path}`)
    if (!user) return { status: 307, headers: { location: '/welcome' }, body: '' }
    if (path === '/api/login') {
      const b = body as { username: string; password: string }
      if (b.username !== user || b.password !== pass) return { status: 401, headers: {}, body: '' }
      session = `c${++n}`
      return { status: 200, headers: { 'set-cookie': [`auth=${session}; Secure; Path=/`] }, body: '' }
    }
    if (!cookie || cookie !== session) return { status: 401, headers: {}, body: '' }
    if (path === '/api/apps')
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({ apps: [{ name: 'Desktop', uuid: 'a-1' }, { name: 'Steam', uuid: 'a-2' }], current_app: 'a-2', host_name: 'JP-Desktop' })
      }
    if (path === '/api/clients/list')
      return { status: 200, headers: {}, body: JSON.stringify({ named_certs: [{ name: 'TV', uuid: 'c-1', connected: true, display_mode: '' }], status: true }) }
    if (path === '/api/pin') return { status: 200, headers: {}, body: JSON.stringify({ status: (body as { pin: string }).pin === '1234' }) }
    return { status: 200, headers: {}, body: JSON.stringify({ status: true }) }
  }
  return { transport, calls, takeSession: () => (session = 'browser') }
}

function service(transport: ApolloTransport) {
  let saved: SavedApolloLogin | null = null
  const apollo = new ApolloService({
    logger,
    saved: () => saved,
    save: (login) => (saved = login),
    encrypt: (p) => Buffer.from(p).toString('base64'),
    decrypt: (c) => Buffer.from(c, 'base64').toString(),
    transport
  })
  return { apollo, saved: () => saved }
}

test('parses apps, current app and clients', () => {
  const { apps, hostName } = parseApps({ apps: [{ name: 'A', uuid: '1' }, { bad: true }], current_app: '1', host_name: 'H' })
  assert.deepEqual(apps, [{ uuid: '1', name: 'A', running: true }])
  assert.equal(hostName, 'H')
  assert.equal(parseClients({ named_certs: [{ uuid: 'x', name: '' }] })[0].name, 'Unnamed device')
  assert.equal(cookieFrom({ 'set-cookie': ['auth=abc; Secure'] }), 'abc')
})

test('unreachable and first-time setup', async () => {
  const down = service(async () => {
    throw new Error('ECONNREFUSED')
  })
  assert.equal((await down.apollo.status()).reachable, false)
  const fresh = service(fakeApollo({ username: '' }).transport)
  const status = await fresh.apollo.status()
  assert.equal(status.reachable, true)
  assert.equal(status.needsSetup, true)
})

test('signs in, keeps the password encrypted, lists apps and devices', async () => {
  const fake = fakeApollo()
  const { apollo, saved } = service(fake.transport)
  await assert.rejects(apollo.signIn('jer', 'wrong'), /rejected/)
  assert.equal(saved(), null)
  const status = await apollo.signIn('jer', 'secret')
  assert.notEqual(saved()?.password, 'secret')
  assert.equal(status.signedIn, true)
  assert.equal(status.hostName, 'JP-Desktop')
  assert.deepEqual(status.apps.map((a) => a.running), [false, true])
  assert.equal(status.clients[0].connected, true)
})

test("background refresh doesn't take the session back; an action does", async () => {
  const fake = fakeApollo()
  const { apollo } = service(fake.transport)
  await apollo.signIn('jer', 'secret')
  fake.takeSession()
  const passive = await apollo.status(true)
  assert.equal(passive.sessionTaken, true)
  assert.equal(passive.signedIn, false)
  const active = await apollo.launch('a-1')
  assert.equal(active.signedIn, true)
})

test('pairing checks the PIN', async () => {
  const { apollo } = service(fakeApollo().transport)
  await apollo.signIn('jer', 'secret')
  await assert.rejects(apollo.pair('12', 'TV'), /4-digit/)
  await assert.rejects(apollo.pair('9999', 'TV'), /could not|failed/i)
  assert.equal((await apollo.pair('1234', 'TV')).signedIn, true)
  await assert.rejects(apollo.unpair('../x'), /Unknown/)
})
