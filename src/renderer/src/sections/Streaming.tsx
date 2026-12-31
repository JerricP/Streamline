import { useCallback, useEffect, useState } from 'react'
import clsx from 'clsx'
import type { StreamingOtp, StreamingStatus } from '@shared/types'
import { Icon } from '../components/Icon'
import { api, errorMessage } from '../lib/api'
import { useApp } from '../state/AppState'

const APOLLO_RELEASES = 'https://github.com/ClassicOldSong/Apollo/releases'

/** Apollo game streaming: apps, paired devices and pairing, through Apollo's own local API. */
export function StreamingSection({ onStatus }: { onStatus?: (status: StreamingStatus | null) => void }) {
  const { notify } = useApp()
  const [status, setStatus] = useState<StreamingStatus | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [port, setPort] = useState('')
  const [pin, setPin] = useState('')
  const [pinName, setPinName] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [otp, setOtp] = useState<StreamingOtp | null>(null)

  useEffect(() => onStatus?.(status), [status, onStatus])

  const refresh = useCallback((passive: boolean) => {
    api.streaming
      .status(passive)
      .then(setStatus)
      .catch(() => undefined)
  }, [])

  // Devices connect and apps start from the other end too, so check now and then.
  useEffect(() => {
    refresh(false)
    const timer = window.setInterval(() => refresh(true), 10000)
    return () => window.clearInterval(timer)
  }, [refresh])

  const run = async (key: string, action: () => Promise<StreamingStatus>, done?: string) => {
    setBusy(key)
    try {
      setStatus(await action())
      if (done) notify(done, 'success')
    } catch (error) {
      notify(errorMessage(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const signIn = () =>
    run('signin', async () => {
      const next = await api.streaming.signIn(username, password, port ? Number(port) : undefined)
      setPassword('')
      return next
    })

  const pair = () =>
    run(
      'pair',
      async () => {
        const next = await api.streaming.pair(pin, pinName)
        setPin('')
        setPinName('')
        return next
      },
      'Device paired'
    )

  const makeOtp = async () => {
    setBusy('otp')
    try {
      setOtp(await api.streaming.otp(passphrase, ''))
    } catch (error) {
      notify(errorMessage(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const openApollo = () => void api.streaming.open().catch((error) => notify(errorMessage(error), 'error'))
  const running = status?.apps.find((app) => app.running)

  return (
    <section className="card" id="streaming">
      <header className="card__head">
        <span className="card__title">
          <Icon name="stream" />
          Streaming
        </span>
        {status?.reachable && (
          <button className="button button--small button--quiet" onClick={openApollo}>
            Apollo settings
            <Icon name="external" size={13} />
          </button>
        )}
      </header>

      <div className="card__body">
        {!status ? (
          <p className="muted">Looking for Apollo…</p>
        ) : !status.reachable ? (
          <div className="empty">
            <h2>Apollo isn't running</h2>
            <p>
              Streamline controls game streaming through Apollo. Install it (or start its service), then come back here.
              Nothing answered on port {status.port}.
            </p>
            <button
              className="button button--small"
              onClick={() => void api.shell.openExternal(APOLLO_RELEASES).catch(() => undefined)}
            >
              Get Apollo
              <Icon name="external" size={13} />
            </button>
          </div>
        ) : status.needsSetup ? (
          <div className="empty">
            <h2>Finish Apollo's first-time setup</h2>
            <p>Apollo needs a web username and password before anything can talk to it. Set them in its page.</p>
            <button className="button button--small" onClick={openApollo}>
              Open Apollo
              <Icon name="external" size={13} />
            </button>
          </div>
        ) : status.sessionTaken ? (
          <div className="empty">
            <h2>Apollo's own page is in use</h2>
            <p>Apollo allows one signed-in page at a time. Reconnecting here signs its browser page out.</p>
            <button className="button button--small" onClick={() => void run('reconnect', () => api.streaming.status(false))}>
              Reconnect
            </button>
          </div>
        ) : !status.signedIn ? (
          <form
            className="stream__signin"
            onSubmit={(event) => {
              event.preventDefault()
              void signIn()
            }}
          >
            {status.error && <p className="note note--warn">{status.error}</p>}
            <p className="muted">Sign in with the username and password you set in Apollo's web page.</p>
            <div className="field">
              <label htmlFor="apollo-user">Username</label>
              <input
                id="apollo-user"
                className="input"
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="apollo-pass">Password</label>
              <input
                id="apollo-pass"
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <details className="fold">
              <summary>Port</summary>
              <div className="field">
                <label htmlFor="apollo-port">Apollo web port</label>
                <input
                  id="apollo-port"
                  className="input"
                  inputMode="numeric"
                  placeholder={String(status.port)}
                  value={port}
                  onChange={(event) => setPort(event.target.value.replace(/\D/g, ''))}
                />
                <span className="field__hint">Only change this if you moved Apollo off its default port.</span>
              </div>
            </details>
            <button className="button button--primary" type="submit" disabled={busy !== null || !username || !password}>
              {busy === 'signin' ? 'Signing in…' : 'Sign in'}
            </button>
            <p className="fine-print">The password is encrypted for your Windows account and stays on this PC.</p>
          </form>
        ) : (
          <>
            <div className={clsx('summary', running && 'summary--attention')}>
              <span className="summary__icon">
                <Icon name={running ? 'stream' : 'check'} size={18} />
              </span>
              <div className="row__main">
                <div className="row__title">{running ? `Streaming ${running.name}` : 'Ready to stream'}</div>
                <div className="row__sub">
                  {status.hostName ?? 'Apollo'} · {status.clients.filter((client) => client.connected).length} connected
                  · {status.clients.length} paired
                </div>
              </div>
              {running && (
                <button
                  className="button button--small"
                  onClick={() => void run('close', () => api.streaming.closeApp(), 'App closed')}
                  disabled={busy !== null}
                >
                  Close app
                </button>
              )}
            </div>

            <h3 className="subhead">Apps</h3>
            {status.apps.length === 0 && <p className="muted">No apps yet. Add them in Apollo settings.</p>}
            {status.apps.map((app) => (
              <div className="row" key={app.uuid}>
                <div className="row__main">
                  <div className="row__title">
                    {app.name} {app.running && <span className="badge badge--accent">Running</span>}
                  </div>
                </div>
                <div className="row__actions">
                  {!app.running && (
                    <button
                      className="button button--small"
                      onClick={() => void run(`launch:${app.uuid}`, () => api.streaming.launch(app.uuid), `${app.name} started`)}
                      disabled={busy !== null}
                    >
                      {busy === `launch:${app.uuid}` ? 'Starting…' : 'Launch'}
                    </button>
                  )}
                </div>
              </div>
            ))}

            <h3 className="subhead">Devices</h3>
            {status.clients.length === 0 && <p className="muted">No devices paired yet.</p>}
            {status.clients.map((client) => (
              <div className="row" key={client.uuid}>
                <div className="row__main">
                  <div className="row__title">
                    {client.name} {client.connected && <span className="badge badge--accent">Connected</span>}
                  </div>
                  <div className="row__sub">
                    {client.displayMode ? `Display ${client.displayMode}` : 'Display set by the device'}
                    {client.alwaysUseVirtualDisplay ? ' · always virtual display' : ''}
                  </div>
                </div>
                <div className="row__actions">
                  {client.connected && (
                    <button
                      className="button button--small"
                      onClick={() => void run(`dc:${client.uuid}`, () => api.streaming.disconnect(client.uuid), 'Disconnected')}
                      disabled={busy !== null}
                    >
                      Disconnect
                    </button>
                  )}
                  <button
                    className="button button--small button--quiet"
                    onClick={() => {
                      if (window.confirm(`Unpair ${client.name}? It will need a new PIN to stream again.`))
                        void run(`unpair:${client.uuid}`, () => api.streaming.unpair(client.uuid), 'Device unpaired')
                    }}
                    disabled={busy !== null}
                  >
                    Unpair
                  </button>
                </div>
              </div>
            ))}

            <details className="fold">
              <summary>Pair a device</summary>
              <form
                className="stream__pair"
                onSubmit={(event) => {
                  event.preventDefault()
                  void pair()
                }}
              >
                <p className="muted">Moonlight or Artemis shows a 4-digit PIN when you add this PC. Enter it here.</p>
                <div className="field">
                  <label htmlFor="apollo-pin">PIN</label>
                  <input
                    id="apollo-pin"
                    className="input"
                    inputMode="numeric"
                    maxLength={4}
                    value={pin}
                    onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="apollo-pin-name">Device name</label>
                  <input
                    id="apollo-pin-name"
                    className="input"
                    placeholder="Living room TV"
                    value={pinName}
                    onChange={(event) => setPinName(event.target.value)}
                  />
                </div>
                <button className="button button--primary" type="submit" disabled={busy !== null || pin.length !== 4}>
                  {busy === 'pair' ? 'Pairing…' : 'Pair'}
                </button>
              </form>
              <div className="stream__otp">
                <p className="muted">Or make a one-time code for Artemis, valid for 3 minutes.</p>
                <div className="field">
                  <label htmlFor="apollo-otp">Passphrase</label>
                  <input
                    id="apollo-otp"
                    className="input"
                    value={passphrase}
                    onChange={(event) => setPassphrase(event.target.value)}
                  />
                </div>
                <button
                  className="button button--small"
                  onClick={() => void makeOtp()}
                  disabled={busy !== null || passphrase.length < 4}
                >
                  Make code
                </button>
                {otp && (
                  <p className="note">
                    Code <strong>{otp.otp}</strong> for {otp.hostName || 'this PC'} at {otp.ip}
                  </p>
                )}
              </div>
            </details>

            <div className="stream__foot">
              <button
                className="button button--small button--quiet"
                onClick={() => void run('restart', () => api.streaming.restart(), 'Apollo restarted')}
                disabled={busy !== null}
              >
                <Icon name="refresh" size={13} />
                Restart Apollo
              </button>
              <button
                className="button button--small button--quiet"
                onClick={() => void run('signout', () => api.streaming.signOut())}
                disabled={busy !== null}
              >
                Sign out ({status.username})
              </button>
            </div>
            <p className="fine-print">
              Apollo allows one signed-in page at a time, so its own browser page may ask you to sign in again after
              Streamline uses it.
            </p>
          </>
        )}
      </div>
    </section>
  )
}
