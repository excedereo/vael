import type { Account, Session, JsonlEntry, UsageData, ContextData, SessionMeta } from '../types/index'
import type { ChatHistory, ChatStartOptions, ChatAttachment, CompactTail, CompactSummary } from '../../shared/types.js'

/** Модуль в разделе «Модули»: встроенный (Heartbeat) или страница из папки modules */
export interface ModuleListItem {
  id: string
  name: string
  icon?: string
  running: boolean
  /** page — страница из папки: рисуется в iframe, запуска и остановки нет */
  kind?: 'builtin' | 'page'
  description?: string
  entry?: string
}

/** Модель из ответа CLI на initialize */
export interface ChatModelInfo {
  value: string
  resolvedModel?: string
  displayName: string
  description?: string
  supportedEffortLevels?: string[]
}

/** rate_limit_info из потока CLI */
export interface RateLimitWindow { utilization: number; resetsAt: number; status?: string }
export interface RateLimitInfo {
  status?: string
  unifiedWindows?: { five_hour?: RateLimitWindow; seven_day?: RateLimitWindow }
  overageStatus?: string
}

/** Последний известный rate_limit_info аккаунта и когда он пришёл */
export interface AccountLimits { info: RateLimitInfo; at: number }

export interface ChatInit {
  commands: { name: string; description?: string; argumentHint?: string }[]
  models: ChatModelInfo[]
  account: { email?: string; subscriptionType?: string } | null
}

/** Сырое событие stream-json от CLI; поля разбирает useChatSession */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ChatStreamEvent = { type: string; subtype?: string; [k: string]: any }


/** Запись в очереди побудок Heartbeat. Держать в синхроне с electron/modules/heartbeat.ts */
export interface WakeEntry {
  id: string
  kind: 'one' | 'every'
  at?: number
  intervalMs?: number
  nextAt?: number
  text?: string
  source: 'vaeli' | 'user'
  createdAt: number
}

export interface SessionInfo {
  model: string | null
  effort: string | null
  permissionMode: string | null
  lastText: string | null
  lastAt: string | null
}

export interface AuthInfo {
  loggedIn: boolean
  /** refreshToken истёк — продлить нечем, нужен повторный вход */
  expired: boolean
  /** когда истекает accessToken (продлевается сам) */
  expiresAt: number | null
  /** когда истекает refreshToken — вот это и есть смерть сессии */
  refreshExpiresAt: number | null
  subscriptionType?: string | null
  /** имя из профиля claude.ai — как Claude обращается к человеку */
  displayName?: string | null
}

export interface NetworkInfo {
  ok: boolean
  /** внешний IP, каким его видит Anthropic */
  ip: string | null
  /** ISO-код страны выхода */
  country: string | null
  /** дата-центр Cloudflare (WAW, FRA, …) */
  colo: string | null
  /** сеть недоступна — вердикт о стране выносить нельзя */
  offline: boolean
  error?: string
}

export interface FsEntry {
  name: string
  path: string
  type: 'file' | 'dir'
  size?: number
  mtime?: number
  auto?: boolean
  tag?: string
}

export interface StatsDailyActivity {
  date: string
  messageCount: number
  sessionCount: number
  toolCallCount: number
  /** id активных в этот день сессий — чтобы считать их за период без повторов */
  sessionIds?: string[]
}

export interface StatsModelUsage {
  inputTokens: number
  outputTokens: number
  cacheReadInputTokens: number
  cacheCreationInputTokens: number
  webSearchRequests?: number
}

export interface StatsCache {
  version: number
  lastComputedDate: string
  dailyActivity: StatsDailyActivity[]
  modelUsage: Record<string, StatsModelUsage>
  dailyModelTokens?: Record<string, Record<string, number>>
  /** день → модель → разбивка токенов (для фильтра по периоду) */
  dailyModelUsage?: Record<string, Record<string, StatsModelUsage>>
  totalSessions?: number
  firstSessionDate?: string
  /** Сообщения по часам суток, 0..23 */
  hourCounts?: number[]
  /** день → сессия → токены */
  dailySessionTokens?: Record<string, Record<string, number>>
  sessionTitles?: Record<string, string>
}

// Type-safe wrapper around window.api exposed by preload
export interface ElectronAPI {
  getAccounts: () => Promise<Account[]>
  createAccount: (id: string) => Promise<Account>
  deleteAccount: (id: string) => Promise<{ ok: boolean }>
  logoutAccount: (id: string) => Promise<{ ok: boolean }>
  openAuth: (configDir: string) => Promise<{ ok: boolean }>
  checkCredentials: (configDir: string) => Promise<boolean>
  getAuthInfo: (configDir: string) => Promise<AuthInfo>
  checkNetwork: () => Promise<NetworkInfo>

  getSessions: (accountId: string) => Promise<Session[]>
  readSession: (sessionPath: string) => Promise<JsonlEntry[]>
  deleteSession: (sessionPath: string) => Promise<{ ok: boolean; error?: string }>
  readSessionMeta: (jsonlPath: string) => Promise<SessionMeta>
  writeSessionMeta: (jsonlPath: string, patch: Partial<SessionMeta>) => Promise<SessionMeta>
  getSessionInfo: (jsonlPath: string) => Promise<SessionInfo>
  findNewSessions: (configDir: string, excludeIds: string[]) => Promise<string[]>
  importSessions: (configDir: string) => Promise<{ ok: boolean; imported: string[] }>
  saveAttachment: (buffer: ArrayBuffer, filename: string) => Promise<{ ok: boolean; filePath: string }>
  clipboardRead: () => Promise<{ type: 'text'; text: string } | { type: 'file'; filePath: string } | { type: 'paths'; paths: string[] } | { type: 'empty' }>
  attachmentsGetDirSize: () => Promise<{ bytes: number; count: number }>
  attachmentsClear: (maxAgeDays?: number) => Promise<{ ok: boolean; count: number }>
  attachmentsOpenFolder: () => Promise<{ ok: boolean }>

  switchAccount: (fromId: string, toId: string) => Promise<{ ok: boolean; error?: string }>
  setActiveAccount: (id: string) => Promise<{ ok: boolean }>
  getSettings: () => Promise<Record<string, unknown>>
  saveSettings: (data: unknown) => Promise<{ ok: boolean }>
  getClaudeVersion: () => Promise<string>
  openExternal: (url: string) => Promise<void>
  /** Карточка файла в чате: url — ссылка file:///… */
  fileInfo: (url: string) => Promise<{ path: string; exists: boolean; size: number; isDir: boolean; mtime: number } | null>
  fileThumb: (url: string, size: number) => Promise<string | null>
  fileReveal: (url: string) => Promise<void>
  /** Картинка для галереи: data URL, длинная сторона не больше maxSide */
  fileImage: (url: string, maxSide: number) => Promise<string | null>

  abortRun: () => Promise<{ ok: boolean }>

  // PTY terminal
  ptySpawn: (termId: string, sessionId: string, projectPath: string, configDir: string, cols: number, rows: number, model?: string, effort?: string, permissionMode?: string) => Promise<{ ok: boolean }>
  ptyWrite: (termId: string, data: string) => void
  ptyResize: (termId: string, cols: number, rows: number) => Promise<{ ok: boolean }>
  ptyKill: (termId: string) => Promise<{ ok: boolean }>
  ptyAlive: (termId: string) => Promise<{ alive: boolean }>

  // Chat mode (stream-json)
  chatStart: (opts: ChatStartOptions) => Promise<{ ok: boolean; sessionId: string }>
  chatSend: (sessionId: string, content: string | unknown[]) => Promise<{ ok: boolean }>
  chatInit: (sessionId: string) => Promise<ChatInit | null>
  limitsGet: (configDir: string | null) => Promise<AccountLimits | null>
  onLimitsUpdate: (cb: (configDir: string, value: AccountLimits) => void) => () => void
  chatContextUsage: (sessionId: string) => Promise<{ ok: boolean; totalTokens?: number; maxTokens?: number; error?: string }>
  chatReadAttachments: (paths: string[]) => Promise<ChatAttachment[]>
  chatPickFiles: () => Promise<string[]>
  pathForFile?: (file: File) => string
  chatInterrupt: (sessionId: string) => Promise<{ ok: boolean; error?: string }>
  chatSetModel: (sessionId: string, model: string) => Promise<{ ok: boolean; model?: string; error?: string }>
  chatSetPermissionMode: (sessionId: string, mode: string) => Promise<{ ok: boolean; mode?: string; error?: string }>
  chatKill: (sessionId: string) => Promise<{ ok: boolean }>
  chatAlive: (sessionId: string) => Promise<{ alive: boolean }>
  chatList: () => Promise<{ sessionId: string; hasJsonl: boolean }[]>
  chatHistory: (jsonlPath: string) => Promise<ChatHistory>
  /** Хвост вывода фоновой задачи CLI (файл *.output во временной папке) */
  taskTail: (file: string, bytes?: number) => Promise<{ size: number; text: string } | null>
  chatCompactTail: (jsonlPath: string, pre?: number) => Promise<CompactTail>
  chatSummaries: (jsonlPath: string) => Promise<CompactSummary[]>
  onChatEvent: (cb: (sessionId: string, ev: ChatStreamEvent) => void) => () => void
  onChatExit: (cb: (sessionId: string, code: number | null) => void) => () => void
  onChatCreated: (cb: (sessionId: string) => void) => () => void
  onPtyData: (cb: (termId: string, data: string) => void) => () => void
  onPtyExit: (cb: (termId: string) => void) => () => void

  // Native console window
  nconSpawn: (sessionPath: string, x: number, y: number, w: number, h: number) => Promise<{ ok: boolean }>
  nconMove: (x: number, y: number, w: number, h: number) => Promise<{ ok: boolean }>
  nconKill: () => Promise<{ ok: boolean }>
  nconIsAlive: () => Promise<{ alive: boolean }>
  nconSetVisible: (visible: boolean) => Promise<{ ok: boolean }>

  pickAvatar: () => Promise<string | null>

  onSyncStatus: (cb: (status: string, message?: string) => void) => () => void
  fetchUsage: () => Promise<{ ok: boolean }>
  fetchContext: () => Promise<{ ok: boolean }>
  getCachedUsage: () => Promise<{ ok: boolean }>
  selectSession: (sessionId: string) => Promise<void>
  onUsageData: (cb: (data: { usage: UsageData | null; context: ContextData | null }) => void) => () => void
  consoleFlush: () => Promise<{ ok: boolean }>
  onConsoleLog: (cb: (entry: { level: string; text: string; ts: number }) => void) => () => void
  listThemes: () => Promise<Array<{ file: string; name: string; vars: Record<string, string> }>>
  openThemesFolder: () => Promise<{ ok: boolean }>

  checkDeps: () => Promise<{ npm: string | null; claude: string | null; ready: boolean }>
  installClaude: () => Promise<{ ok: boolean; log: string }>
  installClaudeVersion: (version: string) => Promise<{ ok: boolean; log: string }>
  tempSave: (buffer: ArrayBuffer, filename: string) => Promise<{ ok: boolean; filePath: string }>
  tempDelete: (filePath: string) => Promise<{ ok: boolean }>
  tempClear: () => Promise<{ ok: boolean; count: number }>
  tempGetSettings: () => Promise<Record<string, unknown>>
  tempSaveSettings: (data: Record<string, unknown>) => Promise<{ ok: boolean }>
  tempCancelCleanup: () => Promise<{ ok: boolean }>
  tempGetDirSize: () => Promise<{ bytes: number; count: number }>
  onTempCleanupStart: (cb: (autoDelete: string) => void) => () => void
  onTempCleanupDone: (cb: (count: number) => void) => () => void
  onTempCleanupCancelled: (cb: () => void) => () => void

  windowMinimize: () => Promise<void>
  windowMaximize: () => Promise<void>
  windowClose: () => Promise<void>
  windowIsMaximized: () => Promise<boolean>
  /** Цвета системных кнопок окна (titleBarOverlay) */
  windowSetOverlay: (color: string, symbolColor: string) => Promise<void>

  updateDownload: () => Promise<void>
  updateInstall: () => Promise<void>

  onSessionReload: (cb: (sessionId: string) => void) => () => void
  onSessionCreated: (cb: (sessionId: string) => void) => () => void

  // Session status watching
  watchSession: (sessionId: string, jsonlPath: string) => Promise<{ ok: boolean }>
  unwatchSession: (sessionId: string) => Promise<{ ok: boolean }>
  onSessionStatus: (cb: (sessionId: string, status: string) => void) => () => void
  onSessionStatusLog: (cb: (sessionId: string, transition: string) => void) => () => void
  setActiveSessionForNotify: (sessionId: string | null) => void
  setSessionTitleForNotify: (sessionId: string, title: string) => void
  onNotificationOpenSession: (cb: (sessionId: string) => void) => () => void
  applyNotificationSettings: (settings: {
    enabled: boolean
    corner: string
    width: number
    scale: number
    maxStack: number
    holdSeconds: number
    holdForever: boolean
    soundEnabled: boolean
    soundFile: string
    soundVolume: number
  }) => void
  previewNotifications: () => void
  previewNotification: (kind: 'asking' | 'done' | 'error') => void
  getNotificationMaxStack: (scale: number) => Promise<number>
  getNotificationSounds: () => Promise<string[]>
  getNotificationWorkArea: () => Promise<{ width: number; height: number; scaleFactor: number }>
  onSessionReply: (cb: (sessionId: string, text: string) => void) => () => void

  // Pyre modules
  modulesList: () => Promise<ModuleListItem[]>
  modulesGetSettings: (id: string) => Promise<Record<string, unknown> | null>
  modulesSetSettings: (id: string, settings: Record<string, unknown>) => Promise<{ ok: boolean }>
  modulesStart: (id: string) => Promise<{ ok: boolean }>
  modulesStop: (id: string) => Promise<{ ok: boolean }>
  modulesCreate: (name: string) => Promise<{ ok: true; id: string } | { ok: false; error: string }>
  modulesOpenFolder: (id?: string) => Promise<void>
  modulesCall?: (id: string, method: string, args: unknown[]) => Promise<{ ok: true; result: unknown } | { ok: false; error: string }>
  diagList?: () => Promise<DiagCheck[]>
  diagRun?: (id: string) => Promise<DiagResult>
  onModuleEvent?: (cb: (id: string, name: string, data: unknown) => void) => () => void
  onModulesChanged: (cb: () => void) => () => void

  // Heartbeat
  heartbeatQueue: () => Promise<WakeEntry[]>
  heartbeatCancel: (id: string) => Promise<{ ok: boolean }>
  heartbeatAdd: (entry: WakeEntry) => Promise<{ ok: boolean }>
  heartbeatClear: () => Promise<{ ok: boolean }>
  heartbeatHealth: () => Promise<{ blocked: string | null; alive: string[] }>
  onHeartbeatSettingsChanged: (cb: (s: Record<string, unknown>) => void) => () => void
  onHeartbeatQueue: (cb: (queue: WakeEntry[]) => void) => () => void
  onHeartbeatFired: (cb: (info: { message: string; at: number }) => void) => () => void

  getStats: (configDir?: string) => Promise<{ ok: boolean; data: StatsCache | null }>
  getVaelVersion: () => Promise<string>
  setAutoDownload: (enabled: boolean) => Promise<void>
  onUpdateAvailable: (cb: (version: string) => void) => () => void
  onUpdateProgress: (cb: (progress: number) => void) => () => void
  onUpdateReady: (cb: () => void) => () => void
  onUpdateError: (cb: (message: string) => void) => () => void
}

declare global {
  interface Window {
    api: ElectronAPI
  }
}

export const api: ElectronAPI = window.api

/** Проверка из диагностики (Настройки → Для разработчика) */
export interface DiagCheck { id: string; group: string; title: string; desc: string; costly?: boolean }
export interface DiagResult { status: 'ok' | 'warn' | 'fail'; summary: string; details?: string[]; ms: number }
