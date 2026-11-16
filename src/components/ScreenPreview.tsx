import { useEffect, useRef, useState } from 'react'
import { X, ChevronRight, Check } from 'lucide-react'
import type { Account } from '../types/index'
import { LanguageScreen } from './LanguageScreen.js'
import { DepsScreen } from './DepsScreen.js'
import { FirstLaunch } from './FirstLaunch.js'
import { t } from '../lib/i18n.js'

// Экраны первого запуска поверх программы — посмотреть и пройти, ничего не
// меняя: язык не переключается, Claude Code не ставится (лог поддельный),
// аккаунт не создаётся и терминал входа не открывается.

export type ScreenId = 'lang' | 'deps' | 'deps-no-npm' | 'first' | 'relogin' | 'full'

export const SCREENS: { id: ScreenId; title: string; desc: string }[] = [
  { id: 'full', title: t('Первый запуск целиком', 'Whole first launch'), desc: t('Язык → установка Claude Code → вход, как видит новый человек', 'Language → Claude Code install → sign-in, as a new user sees it') },
  { id: 'lang', title: t('Выбор языка', 'Language'), desc: t('Самый первый экран', 'The very first screen') },
  { id: 'deps', title: t('Claude Code не найден', 'Claude Code not found'), desc: t('npm есть — предлагаем поставить; установка с поддельным логом', 'npm is present — offer to install; fake install log') },
  { id: 'deps-no-npm', title: t('Нет Node.js', 'No Node.js'), desc: t('Нет ни npm, ни claude', 'Neither npm nor claude') },
  { id: 'first', title: t('Первый вход', 'First sign-in'), desc: t('Аккаунтов нет — создать и войти', 'No accounts — create one and sign in') },
  { id: 'relogin', title: t('Войти снова', 'Sign in again'), desc: t('Аккаунты есть, но из всех вышли', 'Accounts exist, but all are signed out') },
]

const FULL: ScreenId[] = ['lang', 'deps', 'first']

const FAKE_LOG = [
  'npm install -g @anthropic-ai/claude-code',
  'npm http fetch GET 200 https://registry.npmjs.org/@anthropic-ai%2fclaude-code',
  'added 3 packages in 4s',
  'claude --version → 2.1.326 (Claude Code)',
]

/** DepsScreen с поддельной установкой: лог идёт построчно, потом «готово» */
function DepsDemo({ npm, onDone }: { npm: string | null; onDone: () => void }) {
  const [installing, setInstalling] = useState(false)
  const [log, setLog] = useState<string | null>(null)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const install = () => {
    setInstalling(true)
    setLog('')
    FAKE_LOG.forEach((line, i) => timers.current.push(window.setTimeout(() => setLog(l => (l ? l + '\n' : '') + line), 700 * (i + 1))))
    timers.current.push(window.setTimeout(() => { setInstalling(false); onDone() }, 700 * (FAKE_LOG.length + 1)))
  }
  return <DepsScreen deps={{ npm, claude: null }} installing={installing} installLog={log} onInstall={install} onRecheck={onDone} />
}

function Finished({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 bg-bg-base flex items-center justify-center">
      <div className="flex flex-col items-center text-center gap-3">
        <span className="w-12 h-12 rounded-full grid place-items-center" style={{ background: 'color-mix(in srgb, #6fcf8f 18%, transparent)', color: '#6fcf8f' }}><Check size={22} strokeWidth={2.6} /></span>
        <h1 className="text-[20px] font-medium text-text-primary">{t('Первый запуск пройден', 'First launch completed')}</h1>
        <p className="text-[13px] text-text-muted">{t('Дальше человек попадает в обычный Vael', 'Next the user lands in regular Vael')}</p>
        <button className="acc-btn mt-2" onClick={onClose}>{t('Закрыть просмотр', 'Close preview')}</button>
      </div>
    </div>
  )
}

export function ScreenPreview({ screen, accounts, onClose }: { screen: ScreenId; accounts: Account[]; onClose: () => void }) {
  const steps = screen === 'full' ? FULL : [screen]
  const [step, setStep] = useState(0)
  const [finished, setFinished] = useState(false)
  const next = () => step + 1 < steps.length ? setStep(step + 1) : (screen === 'full' ? setFinished(true) : onClose())

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  const current = steps[step]
  const title = SCREENS.find(s => s.id === current)?.title ?? ''
  // Для «войти снова» — настоящие имена аккаунтов, но вход всё равно поддельный
  const relogin = accounts.length ? accounts : [{ id: 'demo', name: 'demo', configDir: '' } as Account]

  return (
    <div className="screen-preview">
      {finished ? <Finished onClose={onClose} />
        : current === 'lang' ? <LanguageScreen onPick={next} />
        : current === 'deps' ? <DepsDemo key="deps" npm="10.9.2" onDone={next} />
        : current === 'deps-no-npm' ? <DepsDemo key="deps-no-npm" npm={null} onDone={next} />
        : current === 'first' ? <FirstLaunch demo onCreated={next} />
        : <FirstLaunch demo relogin={relogin} onCreated={next} />}

      <div className="screen-preview-bar">
        <span className="screen-preview-dot" />
        <span>{t('Просмотр', 'Preview')} · {finished ? t('готово', 'done') : title}{steps.length > 1 && !finished ? ` · ${step + 1}/${steps.length}` : ''}</span>
        {!finished && steps.length > 1 && <button onClick={next} title={t('Следующий экран', 'Next screen')}><ChevronRight size={14} /></button>}
        <button onClick={onClose} title={t('Закрыть (Esc)', 'Close (Esc)')}><X size={14} /></button>
      </div>
    </div>
  )
}
