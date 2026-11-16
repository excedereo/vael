import { useEffect, useMemo, useState } from 'react'
import { Check, X, AlertTriangle, Loader2, Play, Copy, ChevronRight, Zap } from 'lucide-react'
import { api, type DiagCheck, type DiagResult } from '../lib/api.js'
import { cn } from '../lib/utils.js'
import { t } from '../lib/i18n.js'

// Диагностика: проверки «работает ли X на этом компьютере» — от Claude Code до
// модулей. Всё сразу или по одной; итог можно скопировать в отчёт об ошибке.

type Run = { state: 'idle' } | { state: 'running' } | ({ state: 'done' } & DiagResult)

function StatusIcon({ run }: { run: Run | undefined }) {
  if (!run || run.state === 'idle') return <span className="diag-ico is-idle" />
  if (run.state === 'running') return <span className="diag-ico is-running"><Loader2 size={13} className="animate-spin" /></span>
  if (run.status === 'ok') return <span className="diag-ico is-ok"><Check size={13} strokeWidth={2.6} /></span>
  if (run.status === 'warn') return <span className="diag-ico is-warn"><AlertTriangle size={12} strokeWidth={2.4} /></span>
  return <span className="diag-ico is-fail"><X size={13} strokeWidth={2.6} /></span>
}

export function DiagnosticsPage() {
  const [checks, setChecks] = useState<DiagCheck[]>([])
  const [runs, setRuns] = useState<Record<string, Run>>({})
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [copied, setCopied] = useState(false)

  useEffect(() => { api.diagList?.().then(setChecks).catch(() => {}) }, [])

  const groups = useMemo(() => {
    const m = new Map<string, DiagCheck[]>()
    for (const c of checks) m.set(c.group, [...(m.get(c.group) ?? []), c])
    return [...m]
  }, [checks])

  const runOne = async (id: string) => {
    if (!api.diagRun) return
    setRuns(r => ({ ...r, [id]: { state: 'running' } }))
    try {
      const res = await api.diagRun(id)
      setRuns(r => ({ ...r, [id]: { state: 'done', ...res } }))
      // Проблему сразу раскрываем — подробности там самое важное
      if (res.status !== 'ok') setOpen(o => ({ ...o, [id]: true }))
    } catch (e) {
      setRuns(r => ({ ...r, [id]: { state: 'done', status: 'fail', summary: String((e as Error).message), ms: 0 } }))
    }
  }

  // Параллельно, но не всё разом: сеть и запуск процессов мешают друг другу
  const runAll = async () => {
    const queue = checks.filter(c => !c.costly).map(c => c.id)
    const worker = async () => { for (let id = queue.shift(); id; id = queue.shift()) await runOne(id) }
    await Promise.all([worker(), worker(), worker()])
  }

  const anyRunning = Object.values(runs).some(r => r.state === 'running')
  const done = checks.map(c => runs[c.id]).filter((r): r is Extract<Run, { state: 'done' }> => r?.state === 'done')
  const count = (s: DiagResult['status']) => done.filter(r => r.status === s).length

  const copyReport = async () => {
    const lines = [`Vael — диагностика, ${new Date().toLocaleString('ru-RU')}`, '']
    for (const [group, list] of groups) {
      lines.push(`## ${group}`)
      for (const c of list) {
        const r = runs[c.id]
        if (r?.state !== 'done') { lines.push(`- ${c.title}: не запускалась`); continue }
        const mark = r.status === 'ok' ? 'OK' : r.status === 'warn' ? 'ВНИМАНИЕ' : 'ОШИБКА'
        lines.push(`- [${mark}] ${c.title}: ${r.summary}`)
        for (const d of r.details ?? []) lines.push(`    ${d}`)
      }
      lines.push('')
    }
    await navigator.clipboard.writeText(lines.join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="diag">
      <div className="diag-head">
        <div>
          <h1>{t('Диагностика', 'Diagnostics')}</h1>
          <p>{done.length
            ? t(`Пройдено ${count('ok')} · замечаний ${count('warn')} · ошибок ${count('fail')}`, `Passed ${count('ok')} · warnings ${count('warn')} · errors ${count('fail')}`)
            : t('Проверки того, что Vael и Claude Code работают на этом компьютере', 'Checks that Vael and Claude Code work on this computer')}</p>
        </div>
        <span className="flex-1" />
        <button className="diag-btn" onClick={copyReport} disabled={!done.length}>
          {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? t('Скопировано', 'Copied') : t('Копировать отчёт', 'Copy report')}
        </button>
        <button className="diag-btn is-primary" onClick={runAll} disabled={anyRunning || !checks.length}>
          {anyRunning ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}{t('Запустить всё', 'Run all')}
        </button>
      </div>

      {groups.map(([group, list]) => (
        <section key={group} className="diag-group">
          <h2>{group}</h2>
          <div className="diag-list">
            {list.map(c => {
              const r = runs[c.id]
              const res = r?.state === 'done' ? r : null
              const expandable = !!res?.details?.length
              return (
                <div key={c.id} className={cn('diag-row', res && `is-${res.status}`, open[c.id] && 'is-open')}>
                  <div className="diag-main" onClick={() => expandable && setOpen(o => ({ ...o, [c.id]: !o[c.id] }))} style={{ cursor: expandable ? 'pointer' : 'default' }}>
                    <StatusIcon run={r} />
                    <div className="diag-text">
                      <div className="diag-title">
                        {c.title}
                        {c.costly && <span className="diag-tag" title={t('Тратит немного лимита — в «Запустить всё» не входит', 'Uses a little quota — not part of Run all')}><Zap size={10} />{t('запрос', 'request')}</span>}
                      </div>
                      <div className="diag-sub">{res ? res.summary : c.desc}</div>
                    </div>
                    {res && <span className="diag-ms">{res.ms < 1000 ? `${res.ms} мс` : `${(res.ms / 1000).toFixed(1)} с`}</span>}
                    {expandable && <ChevronRight size={14} className="diag-caret" />}
                    <button className="diag-run" onClick={e => { e.stopPropagation(); void runOne(c.id) }} disabled={r?.state === 'running'} title={t('Запустить', 'Run')}>
                      <Play size={12} />
                    </button>
                  </div>
                  {expandable && open[c.id] && (
                    <div className="diag-details">{res!.details!.map((d, i) => <div key={i}>{d}</div>)}</div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
