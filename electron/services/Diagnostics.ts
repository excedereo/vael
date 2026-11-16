import { app } from 'electron'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFile } from 'child_process'
import * as pty from 'node-pty'
import type { AccountManager } from '../AccountManager.js'
import { claudeExe } from './ClaudeBin.js'
import { fetchNetworkInfo } from './NetworkCheckService.js'
import { PATHS } from './SettingsService.js'
import { backendReport, listUserModules, MODULES_DIR } from './UserModules.js'

// Диагностика: набор независимых проверок «работает ли X на этом компьютере».
// Каждая возвращает статус и пару строк подробностей — и человеку понятно, и
// в отчёт об ошибке можно скопировать как есть. Ничего не меняет, кроме
// одного тестового файла во временной папке (создаётся и сразу удаляется).

export type DiagStatus = 'ok' | 'warn' | 'fail'
export interface DiagResult { status: DiagStatus; summary: string; details?: string[] }
export interface DiagCheck {
  id: string
  group: string
  title: string
  desc: string
  /** Тратит запрос к модели — в «Запустить всё» не входит */
  costly?: boolean
}

type Runner = DiagCheck & { run: (am: AccountManager) => Promise<DiagResult> }

const ok = (summary: string, details?: string[]): DiagResult => ({ status: 'ok', summary, details })
const warn = (summary: string, details?: string[]): DiagResult => ({ status: 'warn', summary, details })
const fail = (summary: string, details?: string[]): DiagResult => ({ status: 'fail', summary, details })

function run(file: string, args: string[], opts: { timeout: number; env?: NodeJS.ProcessEnv; cwd?: string }): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise(resolve => {
    execFile(file, args, { timeout: opts.timeout, env: opts.env, cwd: opts.cwd, shell: file.endsWith('.cmd'), windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => resolve({ code: error ? ((error as { code?: number }).code ?? 1) : 0, out: String(stdout).trim(), err: String(stderr || error?.message || '').trim() }))
  })
}

async function fetchJson(url: string, timeoutMs = 8000): Promise<unknown> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'Vael-diagnostics' } })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.json()
  } finally { clearTimeout(t) }
}

/** 2.1.310 < 2.1.322 */
function olderThan(a: string, b: string): boolean {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0
    if (x !== y) return x < y
  }
  return false
}

function activeConfigDir(am: AccountManager): { id: string; dir: string } | null {
  const id = am.getActiveAccountId()
  const acc = id ? am.getAccount(id) : undefined
  return acc ? { id: acc.id, dir: acc.configDir } : null
}

function dirSize(dir: string, depth = 3): { bytes: number; files: number } {
  let bytes = 0, files = 0
  let entries: fs.Dirent[] = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return { bytes, files } }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (depth > 0) { const s = dirSize(p, depth - 1); bytes += s.bytes; files += s.files } }
    else { try { bytes += fs.statSync(p).size; files++ } catch {} }
  }
  return { bytes, files }
}
const mb = (b: number) => b >= 1e9 ? (b / 1e9).toFixed(2) + ' ГБ' : (b / 1e6).toFixed(1) + ' МБ'

const CHECKS: Runner[] = [
  // ── Claude Code ────────────────────────────────────────────────────────────
  {
    id: 'cli.found', group: 'Claude Code', title: 'Claude Code установлен', desc: 'Найден ли исполняемый файл claude',
    run: async () => {
      const exe = claudeExe()
      if (!fs.existsSync(exe)) return fail('claude не найден', [`Искали: ${exe}`, 'Поставить можно с экрана зависимостей или командой npm i -g @anthropic-ai/claude-code'])
      return ok(path.basename(exe), [exe])
    },
  },
  {
    id: 'cli.version', group: 'Claude Code', title: 'Версия Claude Code', desc: 'Запускается ли claude и не устарел ли',
    run: async () => {
      const exe = claudeExe()
      const r = await run(exe, ['--version'], { timeout: 20000 })
      const v = r.out.match(/\d+\.\d+\.\d+/)?.[0]
      if (!v) return fail('claude не запускается', [r.err || r.out || `код выхода ${r.code}`])
      try {
        const latest = (await fetchJson('https://registry.npmjs.org/@anthropic-ai/claude-code/latest') as { version?: string }).version
        if (latest && olderThan(v, latest)) return warn(`${v} — есть ${latest}`, ['Обновить: claude update'])
        return ok(latest ? `${v} — последняя` : v)
      } catch { return ok(v, ['Свежую версию узнать не удалось — нет сети до npm']) }
    },
  },
  {
    id: 'cli.auth', group: 'Claude Code', title: 'Вход в аккаунт', desc: 'Выполнен ли вход в активном аккаунте Vael',
    run: async am => {
      const acc = activeConfigDir(am)
      if (!acc) return fail('Нет активного аккаунта')
      let email: string | undefined
      try {
        const cfg = JSON.parse(fs.readFileSync(path.join(acc.dir, '.claude.json'), 'utf-8')) as { oauthAccount?: { emailAddress?: string; email?: string } }
        email = cfg.oauthAccount?.emailAddress || cfg.oauthAccount?.email
      } catch {}
      const creds = fs.existsSync(path.join(acc.dir, '.credentials.json'))
      if (!email) return warn(`Аккаунт «${acc.id}» без входа`, [acc.dir, 'Войти: Аккаунты → Войти'])
      return ok(email, [`Аккаунт: ${acc.id}`, acc.dir, creds ? 'Ключи входа на месте' : 'Файла ключей нет — вход может держаться в системном хранилище'])
    },
  },
  {
    id: 'cli.request', group: 'Claude Code', title: 'Запрос к модели', costly: true,
    desc: 'Короткий настоящий запрос (Haiku, без инструментов, без сохранения сессии). Тратит немного лимита',
    run: async am => {
      const acc = activeConfigDir(am)
      const env = { ...process.env }
      if (acc) env.CLAUDE_CONFIG_DIR = acc.dir
      const t = Date.now()
      const r = await run(claudeExe(), ['-p', 'Ответь одним словом: работает', '--model', 'haiku', '--tools', '', '--no-session-persistence'], { timeout: 90000, env, cwd: os.homedir() })
      const ms = Date.now() - t
      if (r.code !== 0 || !r.out) return fail('Модель не ответила', [r.err || r.out || `код выхода ${r.code}`].map(s => s.slice(0, 400)))
      return ok(`ответ за ${(ms / 1000).toFixed(1)} с`, [`«${r.out.slice(0, 120)}»`])
    },
  },

  // ── Сеть ───────────────────────────────────────────────────────────────────
  {
    id: 'net.anthropic', group: 'Сеть', title: 'Связь с Anthropic', desc: 'Доступен ли API и из какой страны видят подключение',
    run: async () => {
      const n = await fetchNetworkInfo()
      if (n.offline || !n.ok) return fail('Anthropic недоступен', [n.error || 'нет ответа'])
      return ok(`выход: ${n.country ?? '?'}`, [`IP ${n.ip ?? '?'}`, `узел Cloudflare: ${n.colo ?? '?'}`])
    },
  },
  {
    id: 'net.updates', group: 'Сеть', title: 'Обновления Vael', desc: 'Доступен ли GitHub и есть ли новая версия',
    run: async () => {
      const cur = app.getVersion()
      try {
        const rel = await fetchJson('https://api.github.com/repos/excedereo/vael/releases/latest') as { tag_name?: string }
        const latest = rel.tag_name?.replace(/^v/, '')
        if (!latest) return warn('GitHub ответил без версии')
        if (olderThan(cur, latest)) return warn(`${cur} — есть ${latest}`)
        return ok(`${cur} — последняя`)
      } catch (e) { return fail('GitHub недоступен', [String((e as Error).message)]) }
    },
  },

  // ── Система ────────────────────────────────────────────────────────────────
  {
    id: 'sys.pty', group: 'Система', title: 'Терминал (node-pty)', desc: 'Может ли Vael запускать процессы в терминале — на этом работает режим «Терминал»',
    run: () => new Promise(resolve => {
      let out = ''
      let done = false
      const finish = (r: DiagResult) => { if (!done) { done = true; resolve(r) } }
      try {
        const p = pty.spawn(process.env.ComSpec || 'cmd.exe', ['/c', 'echo vael-pty-ok'], { cols: 80, rows: 5, cwd: os.homedir(), env: process.env as Record<string, string> })
        p.onData(d => { out += d })
        p.onExit(() => finish(out.includes('vael-pty-ok') ? ok('работает') : fail('процесс запустился, но вывода нет', [out.slice(0, 200)])))
        setTimeout(() => { try { p.kill() } catch {} ; finish(fail('нет ответа за 8 с')) }, 8000)
      } catch (e) { finish(fail('не запускается', [String((e as Error).message)])) }
    }),
  },
  {
    id: 'sys.folders', group: 'Система', title: 'Папки Vael', desc: 'Есть ли рабочие папки и можно ли в них писать',
    run: async am => {
      const details: string[] = []
      let status: DiagStatus = 'ok'
      const probe = path.join(PATHS.temp, `.diag-${Date.now()}`)
      try {
        fs.mkdirSync(PATHS.temp, { recursive: true })
        fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe)
        details.push(`Запись в ${PATHS.vael} — можно`)
      } catch (e) { status = 'fail'; details.push(`Запись в ${PATHS.temp} — нельзя: ${(e as Error).message}`) }
      if (!fs.existsSync(PATHS.sessions)) { status = 'fail'; details.push(`Нет хранилища сессий ${PATHS.sessions}`) }
      // projects аккаунта должен вести в общее хранилище — иначе сессии разных аккаунтов разъедутся
      const acc = activeConfigDir(am)
      if (acc) {
        const proj = path.join(acc.dir, 'projects')
        try {
          const real = fs.realpathSync(proj)
          if (path.resolve(real).toLowerCase() === path.resolve(PATHS.sessions).toLowerCase()) details.push('Сессии аккаунта ведут в общее хранилище')
          else { if (status === 'ok') status = 'warn'; details.push(`projects аккаунта ведёт не в общее хранилище: ${real}`) }
        } catch { if (status === 'ok') status = 'warn'; details.push(`У аккаунта нет папки projects: ${proj}`) }
      }
      return { status, summary: status === 'ok' ? 'в порядке' : status === 'warn' ? 'есть замечания' : 'проблема', details }
    },
  },
  {
    id: 'sys.disk', group: 'Система', title: 'Место на диске', desc: 'Сколько занимают сессии и служебные файлы',
    run: async () => {
      const s = dirSize(PATHS.sessions), t = dirSize(PATHS.temp, 0), a = dirSize(path.join(PATHS.vael, 'attachments'), 0)
      const free = (() => { try { const st = fs.statfsSync(PATHS.vael); return st.bavail * st.bsize } catch { return null } })()
      const details = [`Сессии: ${mb(s.bytes)} · ${s.files} файлов`, `Временные: ${mb(t.bytes)}`, `Вложения: ${mb(a.bytes)}`]
      if (free !== null) details.push(`Свободно на диске: ${mb(free)}`)
      if (free !== null && free < 2e9) return warn(`мало места: ${mb(free)}`, details)
      return ok(`сессии ${mb(s.bytes)}`, details)
    },
  },
  {
    id: 'sys.app', group: 'Система', title: 'Версии', desc: 'Vael, Electron, Node, Windows — для отчёта об ошибке',
    run: async () => ok(`Vael ${app.getVersion()}`, [
      `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
      `${os.type()} ${os.release()} · ${os.arch()}`,
      app.isPackaged ? `Установлен: ${path.dirname(app.getPath('exe'))}` : 'Режим разработки',
    ]),
  },

  // ── Модули и память ────────────────────────────────────────────────────────
  {
    id: 'mod.modules', group: 'Модули', title: 'Модули', desc: 'Какие модули найдены и загрузились ли их серверные части',
    run: async () => {
      const pages = listUserModules()
      const report = backendReport()
      const failed = report.filter(r => r.error)
      const details = [MODULES_DIR, ...pages.map(p => {
        const r = report.find(x => x.id === p.id)
        return `${p.name}: ${r ? (r.error ? `ошибка — ${r.error}` : 'серверная часть работает') : 'только страница'}`
      })]
      if (failed.length) return fail(`не загрузились: ${failed.map(f => f.id.slice(4)).join(', ')}`, details)
      return ok(pages.length ? `${pages.length} шт., всё работает` : 'модулей нет', details)
    },
  },
  {
    id: 'mod.memory', group: 'Модули', title: 'Блок памяти в CLAUDE.md', desc: 'Есть ли собранный блок памяти и когда он обновлялся',
    run: async () => {
      const p = path.join(os.homedir(), '.claude', 'CLAUDE.md')
      let text = ''
      try { text = fs.readFileSync(p, 'utf-8') } catch { return warn('CLAUDE.md нет', [p]) }
      const s = text.indexOf('<!-- [VAEL MEMORY] -->'), e = text.indexOf('<!-- [/VAEL MEMORY] -->')
      if (s === -1 || e === -1) return warn('блока памяти нет', [p, 'Его собирает модуль «Память»'])
      const kb = ((e - s) / 1024).toFixed(0)
      // Модуль не трогает CLAUDE.md, если блок не изменился, — давность файла сама
      // по себе ничего не значит. Плохо, только если память правили позже блока
      const memRoot = path.join(PATHS.vael, 'memory')
      let newest = 0, newestFile = ''
      const walk = (dir: string, depth: number) => {
        let entries: fs.Dirent[] = []
        try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
        for (const en of entries) {
          const fp = path.join(dir, en.name)
          if (en.isDirectory()) { if (depth > 0 && en.name !== 'archive') walk(fp, depth - 1) }
          else if (en.name.endsWith('.md') || en.name === 'memory.config.json') {
            try { const m = fs.statSync(fp).mtimeMs; if (m > newest) { newest = m; newestFile = fp } } catch {}
          }
        }
      }
      walk(memRoot, 4)
      const blockAt = fs.statSync(p).mtimeMs
      if (newest > blockAt + 60_000) {
        const mins = Math.round((newest - blockAt) / 60000)
        return warn(`память новее блока на ${mins < 60 ? mins + ' мин' : Math.round(mins / 60) + ' ч'}`, [
          `Свежее всего: ${path.relative(memRoot, newestFile)}`,
          'Модуль «Память» не пересобрал блок — открой его и нажми «Пересобрать»; если не помогло, посмотри «Модули» выше',
        ])
      }
      return ok(`${kb} КБ, совпадает с памятью`, [p])
    },
  },
]

export function listChecks(): DiagCheck[] {
  return CHECKS.map(({ run: _r, ...c }) => c)
}

export async function runCheck(am: AccountManager, id: string): Promise<DiagResult & { ms: number }> {
  const c = CHECKS.find(x => x.id === id)
  if (!c) return { status: 'fail', summary: 'нет такой проверки', ms: 0 }
  const t = Date.now()
  try { return { ...(await c.run(am)), ms: Date.now() - t } }
  catch (e) { return { status: 'fail', summary: 'проверка упала', details: [String((e as Error)?.message ?? e)], ms: Date.now() - t } }
}
