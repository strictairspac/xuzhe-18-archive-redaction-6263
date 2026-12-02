import { useState } from 'react'
import { Link } from 'react-router-dom'
import { exportHandoff } from '../core/exports'
import { publicationCheck } from '../domain/publication'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { Button, StatusPill } from '../library'
import ResultPanel from '../components/ResultPanel'
import SectionHead from '../components/SectionHead'

export default function Handoff() {
  const { runs, role, handoffs, manualMarks, reviews, revision } = useWorkspace()
  const [selected, setSelected] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const run = runs.find(row => row.id === selected) ?? runs[0]
  const signed = handoffs.find(handoff => handoff.runId === run?.id)
  const hasReturned = run ? run.itemIds.some(id => reviews[id] === 'returned' || (manualMarks[id] ?? []).some(mark => mark.doubtful)) : false
  const stale = run ? run.revision !== revision : false
  const blockReason = run ? publicationCheck(run, { revision, hasReturned }) : ''

  function download() {
    if (!run || !signed) return
    // 已签发凭证始终可再次导出，遮盖文字与坐标用冻结版，不受后续改稿影响
    exportHandoff(run, signed)
  }

  return <main>
    <SectionHead title={meta.modules[3]} hint="检查输入快照和演算结论，签发并导出交接凭证。导出的凭证只含遮盖预览、命中位置和时间。" />
    {run ? <div className="work-grid">
      <div className="result-stack">
        <section className="panel"><h2>演算历史</h2><div className="run-list">{runs.map(row => <button key={row.id}
          className="run-choice" aria-pressed={run.id === row.id} onClick={() => { setSelected(row.id); setNote(''); setError('') }}>
          <strong>{row.scenario}</strong><small>{rowTime(row.at)} · {row.inputs.length} 条输入 · 改稿第 {row.revision} 版</small>
        </button>)}</div></section>
        <section className="panel">
          <div className="actions"><h2>交接凭证</h2><StatusPill tone={signed ? 'good' : 'neutral'}>{signed ? '已签发' : '待签发'}</StatusPill></div>
          {signed ? <div className="signed-note">{signed.note}<br /><small>{rowTime(signed.at)}</small>
            <p className="frozen-note">遮盖文字与坐标已按签发时的第 {run.revision} 版冻结，重复导出沿用此版本。</p>
          </div> :
            <label className="field"><span>交接说明</span><textarea rows={3} disabled={role !== 'reviewer'} value={note} onChange={event => setNote(event.target.value)} /></label>}
          {!signed && blockReason && <p className="feedback" role="alert">{blockReason}</p>}
          <div className="actions action-row">
            {!signed && <Button primary disabled={role !== 'reviewer' || !!blockReason} onClick={() => setError(workspace.sign(run.id, note))}>{meta.handoff}</Button>}
            <Button onClick={download} disabled={!signed || role === 'reader'}>导出凭证</Button>
          </div>
          {error && <p className="feedback" role="alert">{error}</p>}
          {!signed && role !== 'reviewer' && <p>请切换到复核员签发。</p>}
          {!signed && stale && <p className="feedback">改稿先于签发保存：旧稿的签发请求会失效并被拒绝，请回到{meta.modules[2]}重新生成预览。</p>}
          {!signed && !stale && hasReturned && <p className="feedback">有卷段位置存疑已单独退回，请先在{meta.modules[2]}重新圈选并确认。</p>}
        </section>
      </div>
      <ResultPanel result={run.result} />
    </div> : <section className="empty">暂无结果。<Link className="app-link" to="/workbench">前往{meta.modules[2]}</Link></section>}
  </main>
}
