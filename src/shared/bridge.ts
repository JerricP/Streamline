import type {
  AppInfo,
  DriverReport,
  FanChannelConfig,
  FansStatus,
  LightingState,
  LightingStatus,
  MemoryLightingState,
  MemoryLightingStatus,
  SensorsStatus,
  Settings,
  SetupStatus,
  StreamingOtp,
  StreamingStatus
} from './types'
import { CHANNELS } from './channels'

/**
 * Everything the web UI can ask of the main process. The UI runs in the
 * user's browser and reaches these over the local web server.
 */
export interface StreamlineApi {
  app: {
    info(): Promise<AppInfo>
  }
  settings: {
    get(): Promise<Settings>
    update(patch: Partial<Settings>): Promise<Settings>
  }
  lighting: {
    status(): Promise<LightingStatus>
    apply(state: LightingState): Promise<LightingStatus>
  }
  drivers: {
    last(): Promise<DriverReport | null>
    check(): Promise<DriverReport>
  }
  shell: {
    openExternal(url: string): Promise<{ opened: boolean }>
  }
  sensors: {
    status(): Promise<SensorsStatus>
    /** Turn hardware monitoring on; Windows asks for administrator rights. */
    start(): Promise<SensorsStatus>
    stop(): Promise<SensorsStatus>
  }
  fans: {
    status(): Promise<FansStatus>
    save(controlId: string, config: FanChannelConfig): Promise<FansStatus>
  }
  memoryLighting: {
    /** `rescan` searches the memory bus again. */
    status(rescan?: boolean): Promise<MemoryLightingStatus>
    apply(state: MemoryLightingState): Promise<MemoryLightingStatus>
  }
  setup: {
    status(): Promise<SetupStatus>
  }
  /** Apollo game streaming, driven through Apollo's own local web API. */
  streaming: {
    /** `passive`: a background refresh that won't take the session from Apollo's own page. */
    status(passive?: boolean): Promise<StreamingStatus>
    signIn(username: string, password: string, port?: number): Promise<StreamingStatus>
    signOut(): Promise<StreamingStatus>
    launch(uuid: string): Promise<StreamingStatus>
    closeApp(): Promise<StreamingStatus>
    /** Enter the PIN Moonlight shows; `name` labels the device. */
    pair(pin: string, name: string): Promise<StreamingStatus>
    /** One-time pairing code for Artemis, valid three minutes. */
    otp(passphrase: string, deviceName: string): Promise<StreamingOtp>
    disconnect(uuid: string): Promise<StreamingStatus>
    unpair(uuid: string): Promise<StreamingStatus>
    restart(): Promise<StreamingStatus>
    /** Open Apollo's full settings page in the browser. */
    open(): Promise<{ opened: boolean }>
  }
}

/** Sends one request to the main process and unwraps its result envelope. */
export type Invoke = <T>(channel: string, ...args: unknown[]) => Promise<T>

/** Results from the main process arrive wrapped so errors survive transport. */
export interface Envelope<T> {
  ok: boolean
  value?: T
  error?: string
}

export function unwrap<T>(channel: string, envelope: Envelope<T> | undefined): T {
  if (!envelope || !envelope.ok) {
    throw new Error(envelope?.error ?? `Request to "${channel}" failed`)
  }
  return envelope.value as T
}

export function createApi(invoke: Invoke): StreamlineApi {
  return {
    app: {
      info: () => invoke<AppInfo>(CHANNELS.appInfo)
    },
    settings: {
      get: () => invoke<Settings>(CHANNELS.settingsGet),
      update: (patch) => invoke<Settings>(CHANNELS.settingsUpdate, patch)
    },
    lighting: {
      status: () => invoke<LightingStatus>(CHANNELS.lightingStatus),
      apply: (state) => invoke<LightingStatus>(CHANNELS.lightingApply, state)
    },
    drivers: {
      last: () => invoke<DriverReport | null>(CHANNELS.driversLast),
      check: () => invoke<DriverReport>(CHANNELS.driversCheck)
    },
    shell: {
      openExternal: (url) => invoke<{ opened: boolean }>(CHANNELS.shellOpenExternal, url)
    },
    sensors: {
      status: () => invoke<SensorsStatus>(CHANNELS.sensorsStatus),
      start: () => invoke<SensorsStatus>(CHANNELS.sensorsStart),
      stop: () => invoke<SensorsStatus>(CHANNELS.sensorsStop)
    },
    fans: {
      status: () => invoke<FansStatus>(CHANNELS.fansStatus),
      save: (controlId, config) => invoke<FansStatus>(CHANNELS.fansSave, controlId, config)
    },
    memoryLighting: {
      status: (rescan) => invoke<MemoryLightingStatus>(CHANNELS.memoryLightingStatus, rescan === true),
      apply: (state) => invoke<MemoryLightingStatus>(CHANNELS.memoryLightingApply, state)
    },
    setup: {
      status: () => invoke<SetupStatus>(CHANNELS.setupStatus)
    },
    streaming: {
      status: (passive) => invoke<StreamingStatus>(CHANNELS.streamingStatus, passive === true),
      signIn: (username, password, port) => invoke<StreamingStatus>(CHANNELS.streamingSignIn, username, password, port),
      signOut: () => invoke<StreamingStatus>(CHANNELS.streamingSignOut),
      launch: (uuid) => invoke<StreamingStatus>(CHANNELS.streamingLaunch, uuid),
      closeApp: () => invoke<StreamingStatus>(CHANNELS.streamingCloseApp),
      pair: (pin, name) => invoke<StreamingStatus>(CHANNELS.streamingPair, pin, name),
      otp: (passphrase, deviceName) => invoke<StreamingOtp>(CHANNELS.streamingOtp, passphrase, deviceName),
      disconnect: (uuid) => invoke<StreamingStatus>(CHANNELS.streamingDisconnect, uuid),
      unpair: (uuid) => invoke<StreamingStatus>(CHANNELS.streamingUnpair, uuid),
      restart: () => invoke<StreamingStatus>(CHANNELS.streamingRestart),
      open: () => invoke<{ opened: boolean }>(CHANNELS.streamingOpen)
    }
  }
}
