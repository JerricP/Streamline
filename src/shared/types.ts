/**
 * Shared domain types for Streamline.
 *
 * These types are the single source of truth for the main process and the
 * web UI. Nothing here references Electron so the same file can be compiled
 * for both the node and the web tsconfig.
 */

export type ThemePreference = 'dark' | 'light' | 'system'

/** Page zoom. `auto` follows the window: larger on a 4K screen. */
export type TextSize = 'auto' | 1 | 1.15 | 1.3 | 1.5

export const TEXT_SIZES: readonly TextSize[] = ['auto', 1, 1.15, 1.3, 1.5]

export interface Settings {
  theme: ThemePreference
  accent: string
  textSize: TextSize
  /** Launch Streamline in the tray when Windows starts. */
  startWithWindows: boolean
}

/** How Streamline was installed, for the settings page. */
export interface SetupStatus {
  /** Running from the installer's copy rather than a development build. */
  installed: boolean
  /** The installer's scheduled task is there, so the sensor helper starts without a UAC prompt. */
  silentHelper: boolean
}

export interface AppInfo {
  name: string
  version: string
  electron: string
  node: string
  platform: string
  dataDir: string
}

// ---- Hardware -------------------------------------------------------------

/** Effects the ASUS Aura USB controller runs on its own, without the app. */
export type LightingMode = 'off' | 'static' | 'breathing' | 'flashing' | 'spectrum' | 'rainbow'

export interface LightingState {
  mode: LightingMode
  /** `#rrggbb`; ignored by modes that pick their own colours. */
  color: string
  /** Also drive the addressable (ARGB) headers, not just the onboard LEDs. */
  includeHeaders: boolean
}

export interface AuraDeviceInfo {
  /** OS device path; stable for a session, not across reboots. */
  path: string
  product: string
  productId: string
  firmware: string | null
  mainboardLeds: number
  argbHeaders: number
  /** Raw config table as hex, for diagnosing unfamiliar boards. */
  configTable: string | null
}

export interface LightingStatus {
  devices: AuraDeviceInfo[]
  /**
   * True while Armoury Crate's lighting service is running. It writes to the
   * same controller and will overwrite whatever Streamline sets.
   */
  vendorServiceRunning: boolean
  saved: LightingState | null
}

export type DriverStatus = 'up-to-date' | 'update-available' | 'unknown'

export interface DriverItem {
  category: string
  title: string
  latestVersion: string
  releaseDate: string
  size: string
  downloadUrl: string | null
  installedVersion: string | null
  status: DriverStatus
}

export interface DriverReport {
  checkedAt: number
  /** Board model as reported by SMBIOS, e.g. "ROG STRIX B850-I GAMING WIFI". */
  board: string
  biosVersion: string | null
  os: string
  items: DriverItem[]
  /** Why the BIOS list is missing, when it is; drivers are still listed. */
  biosError: string | null
}

// ---- Sensors and fans -----------------------------------------------------

/** LibreHardwareMonitor's sensor kinds, e.g. "Temperature", "Fan", "Control". */
export type SensorType = string

export interface SensorReading {
  /** Stable LibreHardwareMonitor identifier, e.g. "/lpc/nct6701d/0/fan/1". */
  id: string
  name: string
  type: SensorType
  value: number | null
  min: number | null
  max: number | null
  /** Controls only: Streamline (not the BIOS) currently sets this fan. */
  software: boolean
}

export interface HardwareReading {
  id: string
  /** Sub-hardware is flattened; its name is prefixed with the parent's. */
  name: string
  /** LibreHardwareMonitor's hardware kind, e.g. "Cpu", "SuperIO", "GpuNvidia". */
  type: string
  sensors: SensorReading[]
}

export interface SensorSnapshot {
  at: number
  hardware: HardwareReading[]
}

export type MonitorState = 'off' | 'starting' | 'running' | 'error'

export interface MonitorStatus {
  state: MonitorState
  /** Why monitoring stopped or isn't fully working, in plain words. */
  message: string | null
  /** The PawnIO driver LibreHardwareMonitor needs for the Super I/O chip. Null until known. */
  driverInstalled: boolean | null
  /** Readings come from the built-in simulator, not real hardware (development only). */
  simulated: boolean
  /** Armoury Crate's fan service is running and will fight over the fans. */
  vendorFanServiceRunning: boolean
}

export interface FanCurvePoint {
  /** °C */
  temp: number
  /** Percent, 0-100. */
  duty: number
}

/** `bios`: the board's own Q-Fan control. `fixed`: one speed. `curve`: follow a temperature. */
export type FanMode = 'bios' | 'fixed' | 'curve'

export interface FanChannelConfig {
  /** Your name for the header, e.g. "AIO fans"; null keeps the chip's name. */
  name: string | null
  mode: FanMode
  /** Streamline never runs this fan slower than this, percent. */
  minDuty: number
  fixedDuty: number
  /** Temperature sensor the curve follows. */
  sourceId: string | null
  points: FanCurvePoint[]
}

export interface FanChannel {
  /** The control sensor's id; fan settings are keyed by it. */
  controlId: string
  /** The matching RPM sensor, when the chip reports one. */
  fanId: string | null
  /** Your name if you set one, else the chip's. */
  name: string
  /** The chip's own name for the header, e.g. "Chassis Fan". */
  chipName: string
  rpm: number | null
  /** Duty the chip reports now, percent. */
  duty: number | null
  /** Duty Streamline last asked for, or null while the BIOS is in charge. */
  target: number | null
  /** The curve's temperature right now. */
  sourceTemp: number | null
  /**
   * The fan stopped spinning under Streamline, so it was handed back to the
   * BIOS. Saving its settings again retries.
   */
  stalled: boolean
  /** False for chips Streamline can read but not yet drive safely; they stay on the BIOS. */
  controllable: boolean
  /**
   * Driven by writing the fan chip's own curve (as Armoury Crate does) rather
   * than a duty every second. The chip follows its own CPU temperature input,
   * and keeps running the curve when Streamline isn't.
   */
  chipCurve: boolean
  config: FanChannelConfig
}

export interface TemperatureSource {
  id: string
  name: string
  hardware: string
  value: number | null
}

export interface FansStatus {
  monitor: MonitorStatus
  channels: FanChannel[]
  temperatures: TemperatureSource[]
}

export interface SensorsStatus {
  monitor: MonitorStatus
  snapshot: SensorSnapshot | null
}

// ---- Corsair RGB memory ---------------------------------------------------

/**
 * Effects Corsair's RGB DIMM controllers run on their own. The controller
 * keeps the last one, so it stays without Streamline (or iCUE) running.
 */
export type MemoryLightingMode =
  | 'static'
  | 'breathing'
  | 'colorShift'
  | 'colorWave'
  | 'visor'
  | 'rain'
  | 'marquee'
  | 'sequential'
  | 'rainbowWave'
  | 'rainbow'
  | 'off'

export type MemoryLightingSpeed = 'slow' | 'medium' | 'fast'

export interface MemoryLightingState {
  mode: MemoryLightingMode
  /** `#rrggbb` */
  color: string
  /** Second colour for the two-colour effects. */
  color2: string
  speed: MemoryLightingSpeed
  /** Percent, 0-100. */
  brightness: number
}

export interface MemoryModule {
  /** Which bus and address, as the helper names it; stable while the helper runs. */
  key: string
  /** e.g. "Corsair Vengeance RGB DDR5"; "Corsair RGB memory" for an unknown model. */
  name: string
  bus: string
  /** SMBus address, e.g. 0x58. */
  address: number
  productId: number
  firmware: string
  protocol: number
  /** False for a model Streamline doesn't know yet: shown, but never written to. */
  supported: boolean
}

/** What Windows reports per memory slot (SMBIOS), even without monitoring. */
export interface MemoryStick {
  slot: string
  manufacturer: string
  partNumber: string
}

export interface MemoryLightingStatus {
  /** The elevated sensor helper reaches the memory bus; without it nothing can be found. */
  helperRunning: boolean
  /** Set once the bus has been searched since the helper started. */
  scanned: boolean
  modules: MemoryModule[]
  sticks: MemoryStick[]
  /** Corsair iCUE is running; it writes to the same controllers. */
  vendorAppRunning: boolean
  saved: MemoryLightingState | null
  message: string | null
}

// ---- Game streaming (Apollo) ----------------------------------------------

/** One app Apollo can stream, from its apps list. */
export interface StreamingApp {
  uuid: string
  name: string
  /** True while this app is the one being streamed or launched. */
  running: boolean
}

/** A Moonlight or Artemis device paired with Apollo. */
export interface StreamingClient {
  uuid: string
  name: string
  connected: boolean
  /** e.g. `1920x1080x60`; empty means the client chooses. */
  displayMode: string
  alwaysUseVirtualDisplay: boolean
}

export interface StreamingStatus {
  /** Apollo answered on its local web port. */
  reachable: boolean
  /** Apollo has no web username yet; it has to be set up in its own page first. */
  needsSetup: boolean
  /** Streamline has a working sign-in for Apollo. */
  signedIn: boolean
  /** A username is saved (the password is kept encrypted and never sent back). */
  username: string | null
  port: number
  hostName: string | null
  apps: StreamingApp[]
  clients: StreamingClient[]
  /** Apollo's own page signed in after Streamline; reconnecting will sign that page out. */
  sessionTaken: boolean
  error: string | null
}

export interface StreamingOtp {
  otp: string
  ip: string
  hostName: string
}
