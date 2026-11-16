import { toAlias } from '../lib/modelAlias.js'
import { useState, useEffect, useRef } from 'react'
import { ExternalLink, Trash2, Loader2, X, Plus, FolderOpen } from 'lucide-react'
import { api } from '../lib/api.js'
import { cn } from '../lib/utils.js'
import { loadActiveThemeFile, applyTheme } from '../lib/theme.js'
import { modelChoiceOptions } from '../lib/cliModels.js'
import { BUILTIN_THEMES } from '../lib/builtinThemes.js'
import {
  Section, ToggleRow, Toggle, ThemePicker, Dropdown,
  PageHeader, Row, SegmentedControl,
} from './SettingsComponents.js'
import { Brush, Size, Message, Cpu, Flash, ShieldTick, Monitor, Folder2, Broom, InfoCircle, Refresh2, Global } from 'iconsax-reactjs'
import { NotificationSettingsSection } from './NotificationSettings.js'
import { NotificationPreview } from './NotificationPreview.js'
import { InterfacePreview, SessionsPreview, SystemPreview } from './SettingsPreviews.js'
import { useSettingsTab } from '../lib/sectionTabs.js'
import {
  loadCustomOptions, saveCustomOptions,
  type CustomOption, type OptionCategory,
} from '../lib/customOptions.js'
import { useSettings, loadVpnCheck, saveVpnCheck, DEFAULT_CONTENT_PADDING as SETTINGS_DEFAULT_CONTENT_PADDING } from '../hooks/useSettings.js'
import { NetworkStatusRow } from './NetworkBanner.js'
import type { UISettings } from '../hooks/useSettings.js'
import { t, LANG, setLang } from '../lib/i18n.js'

interface Props {
  onBack: () => void
}

// Re-export для обратной совместимости с App.tsx
export const DEFAULT_CONTENT_PADDING = SETTINGS_DEFAULT_CONTENT_PADDING


export interface DefaultSessionConfig {
  model: string
  effort: string
  permissionMode: string
}

export const DEFAULT_SESSION_CONFIG: DefaultSessionConfig = {
  model: 'sonnet',
  effort: 'high',
  permissionMode: 'bypassPermissions',
}


export function loadDefaultSessionConfig(): DefaultSessionConfig {
  try {
    const raw = localStorage.getItem('vaeli:default-session-config')
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DefaultSessionConfig>
      if (parsed.model && toAlias(parsed.model) !== parsed.model) {
        parsed.model = toAlias(parsed.model)
        localStorage.setItem('vaeli:default-session-config', JSON.stringify({ ...DEFAULT_SESSION_CONFIG, ...parsed }))
      }
      return { ...DEFAULT_SESSION_CONFIG, ...parsed }
    }
  } catch {}
  return DEFAULT_SESSION_CONFIG
}

function saveDefaultSessionConfig(c: DefaultSessionConfig) {
  localStorage.setItem('vaeli:default-session-config', JSON.stringify(c))
}

// Модели — из списка CLI (кэшируется при запуске чата); до первого чата — алиасы
const modelOptions = () => modelChoiceOptions()
const EFFORT_OPTIONS_DEF = [
  { value: 'low',    label: 'Low',    sub: t("быстро, экономно", "fast, economical") },
  { value: 'medium', label: 'Medium', sub: t("баланс", "balanced") },
  { value: 'high',   label: 'High',   sub: t("глубже", "deeper") },
  { value: 'xhigh',  label: 'X-High', sub: t("очень глубоко", "very deep") },
  { value: 'max',    label: 'Max',    sub: t("максимум", "maximum") },
]
const PERMISSION_OPTIONS_DEF = [
  { value: 'bypassPermissions', label: 'Bypass',       sub: t("пропустить все проверки", "skip all checks") },
  { value: 'auto',              label: 'Auto',         sub: t("автоматически", "automatic") },
  { value: 'acceptEdits',       label: 'Accept Edits', sub: t("принимать правки", "accept edits") },
  { value: 'default',           label: 'Default',      sub: t("стандартный", "default") },
  { value: 'plan',              label: 'Plan',         sub: t("только планировать", "plan only") },
]

const CAT_LABELS: Record<OptionCategory, string> = {
  model:      t("Модель", "Model"),
  effort:     t("Мышление", "Thinking"),
  permission: t("Доступ", "Access"),
}

const CAT_COLORS: Record<OptionCategory, { bg: string; text: string }> = {
  model:      { bg: 'rgba(217,119,87,0.12)', text: 'var(--accent)' },
  effort:     { bg: 'rgba(139,92,246,0.12)', text: '#a78bfa' },
  permission: { bg: 'rgba(34,197,94,0.10)',  text: '#4ade80' },
}

function CustomOptionsTable() {
  const cats: OptionCategory[] = ['model', 'effort', 'permission']
  const [allOpts, setAllOpts] = useState<Record<OptionCategory, CustomOption[]>>(() => ({
    model:      loadCustomOptions('model'),
    effort:     loadCustomOptions('effort'),
    permission: loadCustomOptions('permission'),
  }))
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ cat: 'model' as OptionCategory, value: '', label: '', sub: '' })
  const [err, setErr] = useState('')

  const allEntries = cats.flatMap(cat => allOpts[cat].map(opt => ({ cat, opt })))

  const refresh = (cat: OptionCategory, next: CustomOption[]) => {
    setAllOpts(prev => ({ ...prev, [cat]: next }))
    saveCustomOptions(cat, next)
    window.dispatchEvent(new Event('vaeli:customOptionsChanged'))
  }

  const handleAdd = () => {
    const v = form.value.trim()
    const l = form.label.trim()
    if (!v || !l) { setErr(t("Значение и название обязательны", "Value and name are required")); return }
    if (allOpts[form.cat].find(o => o.value === v)) { setErr(t("Такое значение уже есть", "This value already exists")); return }
    refresh(form.cat, [...allOpts[form.cat], { value: v, label: l, sub: form.sub.trim() || undefined }])
    setForm(f => ({ cat: f.cat, value: '', label: '', sub: '' }))
    setAdding(false)
    setErr('')
  }

  const inputBase = [
    'bg-transparent border-b border-border-default',
    'px-0 py-1 text-[13px] text-text-primary placeholder:text-text-ghost',
    'focus:outline-none focus:border-border-strong transition-colors w-full',
  ].join(' ')

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <span className="text-[12px] font-semibold text-text-muted uppercase tracking-[0.08em]">{t("Кастомные опции", "Custom options")}</span>
        {!adding && (
          <button
            onClick={() => setAdding(true)}
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[12px] border border-border-default text-text-muted hover:text-text-primary hover:border-border-strong transition-colors"
          >
            <Plus size={11} />
            {t("Добавить", "Add")}
          </button>
        )}
      </div>

      {allEntries.length === 0 && !adding && (
        <div
          className="rounded-xl border border-dashed border-border-subtle px-4 py-5 text-center text-[13px] text-text-ghost"
          style={{ background: 'var(--bg-surface)' }}
        >
          {t("Нет кастомных опций", "No custom options")}
        </div>
      )}

      {allEntries.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {allEntries.map(({ cat, opt }) => {
            const clr = CAT_COLORS[cat]
            return (
              <div
                key={cat + opt.value}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl border border-border-subtle"
                style={{ background: 'var(--bg-surface)' }}
              >
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-md shrink-0"
                  style={{ background: clr.bg, color: clr.text }}
                >
                  {CAT_LABELS[cat]}
                </span>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="text-[13px] font-medium leading-tight" style={{ color: 'var(--text-primary)' }}>{opt.label}</span>
                  <span className="text-[11px] font-mono mt-0.5 truncate" style={{ color: 'var(--text-faint)' }}>{opt.value}</span>
                </div>
                {opt.sub && (
                  <span className="text-[12px] shrink-0 max-w-[140px] truncate" style={{ color: 'var(--text-muted)' }}>{opt.sub}</span>
                )}
                <button
                  onClick={() => refresh(cat, allOpts[cat].filter(o => o.value !== opt.value))}
                  className="shrink-0 p-1 rounded-lg transition-colors"
                  style={{ color: 'var(--text-ghost)' }}
                  onMouseEnter={e => (e.currentTarget.style.color = '#f87171')}
                  onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-ghost)')}
                >
                  <X size={12} />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {adding && (
        <div
          className="rounded-xl border border-border-default px-4 py-3.5 flex flex-col gap-3"
          style={{ background: 'var(--bg-surface)' }}
        >
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-text-faint uppercase tracking-wider mr-1">{t("Тип", "Type")}</span>
            {cats.map(c => {
              const clr = CAT_COLORS[c]
              const active = form.cat === c
              return (
                <button
                  key={c}
                  onClick={() => setForm(f => ({ ...f, cat: c }))}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase tracking-wide border transition-all"
                  style={active
                    ? { background: clr.bg, color: clr.text, borderColor: 'transparent' }
                    : { borderColor: 'var(--border-subtle)', color: 'var(--text-ghost)', background: 'transparent' }}
                >
                  {CAT_LABELS[c]}
                </button>
              )
            })}
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>{t("Значение / флаг", "Value / flag")}</span>
              <input
                autoFocus
                value={form.value}
                onChange={e => setForm(f => ({ ...f, value: e.target.value }))}
                onKeyDown={e => e.key === 'Enter' && handleAdd()}
                placeholder="claude-opus-5"
                className={inputBase + ' font-mono'}
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>{t("Название", "Name")}</span>
              <input
                value={form.label}
                onChange={e => setForm(f => ({ ...f, label: e.target.value }))}
                onKeyDown={e => e.key === 'Enter' && handleAdd()}
                placeholder="Opus 5"
                className={inputBase}
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>{t("Описание", "Description")}</span>
              <input
                value={form.sub}
                onChange={e => setForm(f => ({ ...f, sub: e.target.value }))}
                onKeyDown={e => e.key === 'Enter' && handleAdd()}
                placeholder={t("необязательно", "optional")}
                className={inputBase}
              />
            </div>
          </div>

          {err && <div className="text-[11px]" style={{ color: '#f87171' }}>{err}</div>}

          <div className="flex items-center gap-2 pt-0.5">
            <button
              onClick={handleAdd}
              className="px-3 py-1.5 rounded-lg text-[12px] font-medium transition-opacity hover:opacity-90"
              style={{ background: 'var(--accent)', color: 'white' }}
            >
              {t("Добавить", "Add")}
            </button>
            <button
              onClick={() => { setAdding(false); setErr('') }}
              className="px-3 py-1.5 rounded-lg text-[12px] border border-border-default transition-colors hover:border-border-strong"
              style={{ color: 'var(--text-muted)' }}
            >
              {t("Отмена", "Cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function SettingsPage(_props: Props) {
  const tab = useSettingsTab()
  const [version, setVersion] = useState<string>('')
  const { uiSettings, setUISettings, notifications, setNotifications } = useSettings()
  const [defaultConfig, setDefaultConfig] = useState<DefaultSessionConfig>(() => loadDefaultSessionConfig())
  const [customModels, setCustomModels]      = useState(() => loadCustomOptions('model'))
  const [customEfforts, setCustomEfforts]    = useState(() => loadCustomOptions('effort'))
  const [customPerms, setCustomPerms]        = useState(() => loadCustomOptions('permission'))

  useEffect(() => {
    const refresh = () => {
      setCustomModels(loadCustomOptions('model'))
      setCustomEfforts(loadCustomOptions('effort'))
      setCustomPerms(loadCustomOptions('permission'))
    }
    window.addEventListener('vaeli:customOptionsChanged', refresh)
    return () => window.removeEventListener('vaeli:customOptionsChanged', refresh)
  }, [])

  const updateUI = (patch: Partial<UISettings>) => {
    const next = { ...uiSettings, ...patch }
    setUISettings(next)
    window.dispatchEvent(new Event('vaeli:uiSettingsChanged'))
  }

  const updateDefaultConfig = (patch: Partial<DefaultSessionConfig>) => {
    const next = { ...defaultConfig, ...patch }
    setDefaultConfig(next)
    saveDefaultSessionConfig(next)
  }

  const [themes, setThemes] = useState<Array<{ file: string; name: string; vars: Record<string, string> }>>([])
  const [activeThemeFile, setActiveThemeFile] = useState<string | null>(null)

  useEffect(() => {
    api.listThemes().then(list => {
      const all = [...BUILTIN_THEMES, ...list]
      setThemes(all)
      const saved = loadActiveThemeFile() ?? '__builtin_claude'
      setActiveThemeFile(saved)
      const found = all.find(t => t.file === saved)
      if (found) applyTheme(found.vars)
    })
  }, [])

  useEffect(() => {
    api.getClaudeVersion().then(v => setVersion(v || ''))
  }, [])

  const [devConsole, setDevConsole] = useState<boolean>(() => {
    try { return JSON.parse(localStorage.getItem('vaeliDevConsole') ?? 'false') } catch { return false }
  })
  const [showDev, setShowDev] = useState<boolean>(() => {
    try { return JSON.parse(localStorage.getItem('vaeliShowDev') ?? 'false') } catch { return false }
  })
  const [autoDownload, setAutoDownload] = useState(() => {
    try { return JSON.parse(localStorage.getItem('vaeliAutoDownload') || 'false') } catch { return false }
  })
  const [vaelVersion, setVaelVersion] = useState<string>('')
  const [vpnCheck, setVpnCheck] = useState(() => loadVpnCheck())

  useEffect(() => {
    api.getVaelVersion().then(v => setVaelVersion(v)).catch(() => {})
  }, [])

  const [tempAutoDelete, setTempAutoDelete] = useState<string>('1d')
  const [tempDirSize, setTempDirSize] = useState<{ bytes: number; count: number } | null>(null)
  const [tempClearing, setTempClearing] = useState(false)
  const [tempClearCountdown, setTempClearCountdown] = useState(0)
  const tempClearCancelRef = useRef<boolean>(false)

  const [attachDirSize, setAttachDirSize] = useState<{ bytes: number; count: number } | null>(null)
  const [attachAutoDelete, setAttachAutoDelete] = useState<string>('never')
  const [attachClearing, setAttachClearing] = useState(false)

  useEffect(() => {
    api.tempGetSettings().then(s => {
      if (s.tempAutoDelete) setTempAutoDelete(s.tempAutoDelete as string)
      if (s.attachAutoDelete) setAttachAutoDelete(s.attachAutoDelete as string)
    })
    api.tempGetDirSize().then(s => setTempDirSize(s))
    api.attachmentsGetDirSize().then(s => setAttachDirSize(s))
  }, [])

  const handleTempClear = async () => {
    setTempClearing(true)
    tempClearCancelRef.current = false
    setTempClearCountdown(3)
    const interval = setInterval(() => {
      setTempClearCountdown(c => c - 1)
    }, 1000)
    await new Promise<void>(resolve => {
      setTimeout(async () => {
        clearInterval(interval)
        if (tempClearCancelRef.current) {
          setTempClearing(false)
          setTempClearCountdown(0)
          resolve()
          return
        }
        await api.tempClear()
        const size = await api.tempGetDirSize()
        setTempDirSize(size)
        setTempClearing(false)
        setTempClearCountdown(0)
        resolve()
      }, 3000)
    })
  }

  return (
    <div className="flex flex-col h-full bg-bg-base">
      <div className="flex flex-1 min-h-0 overflow-y-auto">
        <div className="flex w-full">
          {/* Колонка прижата влево (не mx-auto): в широком окне центрирование
              отрывало настройки от сайдбара и оставляло пустоту слева */}
          {/* Без overflow-y-auto: скроллит внешний контейнер, а свой скроллер
              здесь ломал бы sticky у колонки предпросмотра */}
          <div className="flex-1 py-8 px-10 space-y-6 max-w-[680px] shrink-0">

            {tab === 'interface' && (<>
              <PageHeader
                icon={Brush}
                title={t("Интерфейс", "Interface")}
                desc={t("Тема оформления и то, как раскладывается контент", "Theme and how content is laid out")}
              />

              <Section label={t("Язык", "Language")} icon={Global}>
                <Row icon={Global} label={t("Язык интерфейса", "Interface language")} desc={t("Окно перезагрузится, сессии продолжат работать", "The window reloads, sessions keep running")}>
                  <SegmentedControl value={LANG} options={[{ id: "ru", label: "Русский" }, { id: "en", label: "English" }]} onChange={v => { if (v !== LANG) setLang(v) }} />
                </Row>
              </Section>

              <Section label={t("Тема", "Theme")} icon={Brush}>
                <Row icon={Brush} label={t("Оформление", "Appearance")} desc={t("Свои темы кладутся в папку с темами", "Custom themes go into the themes folder")}>
                  <ThemePicker themes={themes} activeThemeFile={activeThemeFile} setActiveThemeFile={setActiveThemeFile} />
                </Row>
              </Section>

              <Section label={t("Отображение", "Display")} icon={Size}>
                <Row
                  icon={Size}
                  label={t("Отступ контента", "Content padding")}
                  desc={t("Боковые отступы чата и поля ввода", "Side padding of the chat and the input")}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={uiSettings.contentPadding}
                      onChange={e => {
                        const raw = e.target.value.replace(/^0+(\d)/, '$1').replace(/\D/g, '')
                        const v = raw === '' ? 0 : Number(raw)
                        if (v <= 600) updateUI({ contentPadding: v })
                      }}
                      className="w-20 bg-bg-elevated border border-border-default rounded-lg px-2.5 py-1.5 text-[13px] text-text-primary text-right focus:outline-none focus:border-border-strong [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <span className="text-[12px] text-text-muted">px</span>
                  </div>
                </Row>

              </Section>
            </>)}

            {tab === 'notifications' && (
              <NotificationSettingsSection settings={notifications} onChange={setNotifications} />
            )}

            {tab === 'sessions' && (<>
              <PageHeader
                icon={Message}
                title={t("Сессии", "Sessions")}
                desc={t("С какими параметрами стартует новая сессия", "What a new session starts with")}
              />

              <Section label={t("По умолчанию", "Defaults")} icon={Message} desc={t("применяется к новым сессиям", "applies to new sessions")}>
                {([
                  { label: t("Модель", "Model"),   key: 'model' as const,           icon: Cpu,      desc: t("Чем отвечает Claude", "Which model answers"),            options: [...modelOptions(),         ...customModels]  },
                  { label: t("Мышление", "Thinking"), key: 'effort' as const,          icon: Flash,    desc: t("Глубина рассуждений", "Reasoning depth"),            options: [...EFFORT_OPTIONS_DEF,     ...customEfforts] },
                  { label: t("Доступ", "Access"),   key: 'permissionMode' as const,  icon: ShieldTick, desc: t("Что можно делать без спроса", "What it may do without asking"),  options: [...PERMISSION_OPTIONS_DEF, ...customPerms] },
                ] as const).map(({ label, key, icon, desc, options }) => (
                  <Row key={key} icon={icon} label={label} desc={desc}>
                    <Dropdown value={defaultConfig[key]} options={[...options]} onChange={v => updateDefaultConfig({ [key]: v })} />
                  </Row>
                ))}
              </Section>

              <CustomOptionsTable />
            </>)}

            {tab === 'system' && (<>
              <PageHeader
                icon={Monitor}
                title={t("Система", "System")}
                desc={t("Файлы на диске, обновления и служебные параметры", "Files on disk, updates and service options")}
              />

              <Section label={t("Вложения", "Attachments")} icon={Folder2}>
                <Row
                  icon={Folder2}
                  label={t("Папка attachments", "attachments folder")}
                  desc={attachDirSize
                    ? t(`${attachDirSize.count} файлов · ${(attachDirSize.bytes / 1024).toFixed(1)} KB`, `${attachDirSize.count} files · ${(attachDirSize.bytes / 1024).toFixed(1)} KB`)
                    : t("Загрузка…", "Loading…")}
                >
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => api.attachmentsOpenFolder()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] border border-border-default text-text-muted hover:text-text-primary hover:border-border-strong transition-colors"
                    >
                      <FolderOpen size={11} />
                      {t("Открыть", "Open")}
                    </button>
                    <button
                      onClick={async () => {
                        setAttachClearing(true)
                        await api.attachmentsClear()
                        const s = await api.attachmentsGetDirSize()
                        setAttachDirSize(s)
                        setAttachClearing(false)
                      }}
                      disabled={attachClearing}
                      className={cn(
                        'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] border transition-colors',
                        attachClearing
                          ? 'border-border-subtle text-text-ghost cursor-not-allowed'
                          : 'border-border-default text-text-muted hover:text-red-400 hover:border-red-400/30',
                      )}
                    >
                      {attachClearing ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
                      {t("Очистить", "Clear")}
                    </button>
                  </div>
                </Row>
                <Row
                  icon={Broom}
                  label={t("Авто-удаление", "Auto-delete")}
                  desc={t("Удалять вложения старше указанного времени", "Delete attachments older than the given time")}
                >
                  <Dropdown
                    value={attachAutoDelete}
                    options={[
                      { value: '7d',    label: t("7 дней", "7 days") },
                      { value: '14d',   label: t("14 дней", "14 days") },
                      { value: '1mo',   label: t("1 месяц", "1 month") },
                      { value: '3mo',   label: t("3 месяца", "3 months") },
                      { value: 'never', label: t("Никогда", "Never") },
                    ]}
                    onChange={async v => {
                      setAttachAutoDelete(v)
                      await api.tempSaveSettings({ attachAutoDelete: v })
                    }}
                  />
                </Row>
              </Section>

              {/* Временные файлы: вставки и скачанное. Автоочистка срабатывает при запуске Vael */}
              <Section label={t("Временные файлы", "Temporary files")} icon={Broom}>
                <Row
                  icon={Broom}
                  label={t("Папка temp", "temp folder")}
                  desc={tempDirSize
                    ? t(`${tempDirSize.count} файлов · ${(tempDirSize.bytes / 1024 / 1024).toFixed(1)} MB`, `${tempDirSize.count} files · ${(tempDirSize.bytes / 1024 / 1024).toFixed(1)} MB`)
                    : t("Загрузка…", "Loading…")}
                >
                  {/* Три секунды на передумать: очистку можно отменить тем же кликом */}
                  <button
                    onClick={() => { if (tempClearing) tempClearCancelRef.current = true; else void handleTempClear() }}
                    className={cn(
                      'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] border transition-colors',
                      tempClearing
                        ? 'border-red-400/30 text-red-400'
                        : 'border-border-default text-text-muted hover:text-red-400 hover:border-red-400/30',
                    )}
                  >
                    {tempClearing ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
                    {tempClearing ? t(`Отменить · ${tempClearCountdown}`, `Cancel · ${tempClearCountdown}`) : t("Очистить", "Clear")}
                  </button>
                </Row>
                <Row
                  icon={Broom}
                  label={t("Авто-удаление", "Auto-delete")}
                  desc={t("При запуске удалять временные файлы старше", "On launch, delete temporary files older than")}
                >
                  <Dropdown
                    value={tempAutoDelete}
                    options={[
                      { value: '3h',    label: t("3 часа", "3 hours") },
                      { value: '12h',   label: t("12 часов", "12 hours") },
                      { value: '1d',    label: t("1 день", "1 day") },
                      { value: '3d',    label: t("3 дня", "3 days") },
                      { value: '7d',    label: t("7 дней", "7 days") },
                      { value: '1mo',   label: t("1 месяц", "1 month") },
                      { value: 'never', label: t("Никогда", "Never") },
                    ]}
                    onChange={async v => {
                      setTempAutoDelete(v)
                      await api.tempSaveSettings({ tempAutoDelete: v })
                    }}
                  />
                </Row>
              </Section>

              <Section label={t("Обновления", "Updates")} icon={Refresh2}>
                <ToggleRow
                  label={t("Авто-обновление", "Auto-update")}
                  desc={t("Скачивать и устанавливать обновления автоматически", "Download and install updates automatically")}
                  value={autoDownload}
                  onChange={async v => {
                    setAutoDownload(v)
                    localStorage.setItem('vaeliAutoDownload', JSON.stringify(v))
                    await api.setAutoDownload(v)
                  }}
                />
                {vaelVersion && (
                  <Row icon={InfoCircle} label="Vael" desc={t("Текущая версия приложения", "Current app version")}>
                    <a
                      href="#"
                      className="flex items-center gap-1.5 text-[13px] transition-colors"
                      style={{ color: 'color-mix(in srgb, var(--accent) 70%, transparent)' }}
                      onMouseEnter={e => ((e.currentTarget as HTMLElement).style.color = 'var(--accent)')}
                      onMouseLeave={e => ((e.currentTarget as HTMLElement).style.color = 'color-mix(in srgb, var(--accent) 70%, transparent)')}
                      onClick={e => { e.preventDefault(); api.openExternal('https://github.com/excedereo/vael/releases') }}
                    >
                      v{vaelVersion}
                      <ExternalLink size={10} />
                    </a>
                  </Row>
                )}
                {version && (
                  <Row icon={Cpu} label="Claude Code CLI" desc={t("Версия установленного CLI", "Installed CLI version")}>
                    <a
                      href="#"
                      className="flex items-center gap-1.5 text-[13px] transition-colors"
                      style={{ color: 'color-mix(in srgb, var(--accent) 70%, transparent)' }}
                      onMouseEnter={e => ((e.currentTarget as HTMLElement).style.color = 'var(--accent)')}
                      onMouseLeave={e => ((e.currentTarget as HTMLElement).style.color = 'color-mix(in srgb, var(--accent) 70%, transparent)')}
                      onClick={e => { e.preventDefault(); api.openExternal('https://github.com/anthropics/claude-code/releases') }}
                    >
                      v{version}
                      <ExternalLink size={10} />
                    </a>
                  </Row>
                )}
              </Section>

              <Section label={t("Сеть", "Network")} icon={Global} desc={t("как нас видит Anthropic", "how Anthropic sees us")}>
                <Row
                  icon={ShieldTick}
                  label={t("Предупреждать о выключенном VPN", "Warn when VPN is off")}
                  desc={t(`Баннер, если выход из: ${vpnCheck.warnCountries.join(', ')}`, `Banner if the exit is in: ${vpnCheck.warnCountries.join(', ')}`)}
                >
                  <Toggle
                    value={vpnCheck.enabled}
                    onChange={v => {
                      const next = { ...vpnCheck, enabled: v }
                      setVpnCheck(next)
                      saveVpnCheck(next)
                    }}
                  />
                </Row>
                {vpnCheck.enabled && (
                  <Row
                    icon={Global}
                    label={t("Текущий выход", "Current exit")}
                    desc={t("Страна и адрес, которые видит Anthropic", "Country and address Anthropic sees")}
                  >
                    <NetworkStatusRow />
                  </Row>
                )}
              </Section>

              <Section label={t("Для разработчика", "For developers")} icon={Flash} desc={t("служебное", "internal")}>
                <ToggleRow
                  label={t("Включить Dev-настройки", "Enable dev settings")}
                  desc={t("Показать расширенные настройки для разработчиков", "Show advanced settings for developers")}
                  value={showDev}
                  onChange={v => {
                    setShowDev(v)
                    localStorage.setItem('vaeliShowDev', JSON.stringify(v))
                    // При выключении — сбрасываем devConsole, при включении — восстанавливаем
                    if (!v && devConsole) {
                      setDevConsole(false)
                      localStorage.setItem('vaeliDevConsole', 'false')
                      window.dispatchEvent(new Event('vaeli:devConsoleChanged'))
                    }
                  }}
                />
                {showDev && (
                  <Row
                    icon={Flash}
                    label={t("Диагностика", "Diagnostics")}
                    desc={t("Проверить Claude Code, вход, сеть, терминал, папки и модули", "Check Claude Code, sign-in, network, terminal, folders and modules")}
                  >
                    <button
                      onClick={() => {
                        // Диагностика живёт в разделе Dev — включаем его, если был скрыт
                        if (!devConsole) {
                          setDevConsole(true)
                          localStorage.setItem('vaeliDevConsole', 'true')
                          window.dispatchEvent(new Event('vaeli:devConsoleChanged'))
                        }
                        window.dispatchEvent(new Event('vaeli:openDiagnostics'))
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] border border-border-default text-text-muted hover:text-text-primary hover:border-border-strong transition-colors"
                    >
                      {t("Открыть", "Open")}
                    </button>
                  </Row>
                )}
                {showDev && (
                  <ToggleRow
                    label={t("Dev окно", "Dev window")}
                    desc={t("Показывать вкладку Dev в сайдбаре для тестирования", "Show the Dev tab in the sidebar for testing")}
                    value={devConsole}
                    onChange={v => {
                      setDevConsole(v)
                      localStorage.setItem('vaeliDevConsole', JSON.stringify(v))
                      window.dispatchEvent(new Event('vaeli:devConsoleChanged'))
                    }}
                  />
                )}
              </Section>

            </>)}

          </div>

          {/* Правая колонка — живой предпросмотр. Занимает место, которое иначе
              пустует в широком окне, и показывает эффект настроек сразу.
              Показывается только когда окно достаточно широкое */}
          <div className="hidden xl:block flex-1 min-w-0 py-8 pr-10 self-start">
            <div className="sticky top-8 max-w-[420px]">
              {tab === 'notifications' && <NotificationPreview settings={notifications} />}
              {tab === 'interface'     && <InterfacePreview contentPadding={uiSettings.contentPadding} />}
              {tab === 'sessions'      && <SessionsPreview config={defaultConfig} />}
              {tab === 'system'        && (
                <SystemPreview
                  vaelVersion={vaelVersion}
                  cliVersion={version}
                  attachSize={attachDirSize}
                  tempSize={tempDirSize}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
