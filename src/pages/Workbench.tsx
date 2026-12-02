import { useState } from 'react'
import { Link } from 'react-router-dom'
import { meta } from '../core/workspace'
import { controls, scenarios } from '../domain/controls'
import { useWorkspace, workspace } from '../store'
import { Button } from '../library'
import FieldInput from '../components/FieldInput'
import ResultPanel from '../components/ResultPanel'
import ScenarioPicker from '../components/ScenarioPicker'
import SectionHead from '../components/SectionHead'

export default function Workbench() {
  const { items, role, runs, manualMarks, reviews, revision } = useWorkspace()
  const [scenarioIndex, setScenario] = useState(0)
  const [values, setValues] = useState({ ...scenarios[0].values })
  const [excluded, setExcluded] = useState<string[]>([])
  const [error, setError] = useState('')
  const [markError, setMarkError] = useState('')
  const run = runs[0]
  const stale = !!run && run.revision !== revision
  function choose(index: number) {
    setScenario(index)
    setValues({ ...scenarios[index].values })
    setError('')
  }
  function toggle(id: string) {
    setExcluded(excluded.includes(id) ? excluded.filter(value => value !== id) : [...excluded, id])
  }
  function guard(message: string) {
    setMarkError(message)
  }
  return <main>
    <SectionHead title={meta.modules[2]} hint="选择方案与输入记录，生成可以复核的结果。复核员可在右侧原文直接圈选补盖。" />
    <div className="work-grid">
      <form className="panel" noValidate onSubmit={event => {
        event.preventDefault()
        setError(workspace.run(values, scenarios[scenarioIndex].name, items.filter(item => !excluded.includes(item.id)).map(item => item.id)))
      }}>
        <h2>演算方案</h2><ScenarioPicker active={scenarioIndex} onChoose={choose} />
        <div className="form-grid compact">
          {controls.map(field => <FieldInput key={field.key} field={field} value={values[field.key] ?? ''}
            onValue={value => setValues({ ...values, [field.key]: value })} />)}
        </div>
        <fieldset className="checklist"><legend>输入记录</legend>
          {items.map(item => <label key={item.id}><input type="checkbox" checked={!excluded.includes(item.id)} onChange={() => toggle(item.id)} />{item.name}</label>)}
        </fieldset>
        <div className="actions"><Button primary type="submit" disabled={role === 'reader'}>{meta.action}</Button>
          {run && <Link className="app-link" to="/handoff">转到{meta.modules[3]}</Link>}
        </div>
        {error && <p className="feedback" role="alert">{error}</p>}
      </form>
      {run ? <div className="result-stack">
        {stale && <p className="feedback stale-banner" role="alert">
          这份预演基于改稿第 {run.revision} 版，当前已是第 {revision} 版：卷段或人工圈选后来改过，请重新{meta.action}后再签发。
        </p>}
        {markError && <p className="feedback" role="alert">{markError}</p>}
        <ResultPanel result={run.result} live={role === 'reader' ? undefined : {
          reviewer: role === 'reviewer',
          manualMarks: itemId => manualMarks[itemId] ?? [],
          reviews: itemId => reviews[itemId],
          onMark: (itemId, start, end) => guard(workspace.addManualMark(itemId, start, end)),
          onRemoveMark: (itemId, markId) => guard(workspace.removeManualMark(itemId, markId)),
          onConfirm: itemId => guard(workspace.confirmReview(itemId)),
        }} />
      </div> : <section className="panel"><h2>等待演算</h2><p>{meta.method}</p>
        <p>预演可能漏掉只有馆员认得的称呼：生成后由复核员在原文上圈选补盖。</p>
      </section>}
    </div>
  </main>
}
