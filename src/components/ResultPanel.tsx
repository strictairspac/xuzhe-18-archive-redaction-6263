import type { Result, ReviewStatus } from '../core/types'
import { StatusPill } from '../library'
import { Button } from '../library'
import MetricsStrip from './MetricsStrip'
import PlotPanel from './PlotPanel'
import MaskedText from './MaskedText'

type LiveProps = {
  reviewer: boolean
  manualMarks: (itemId: string) => import('../core/types').ManualMark[]
  reviews: (itemId: string) => ReviewStatus | undefined
  onMark: (itemId: string, start: number, end: number) => void
  onRemoveMark: (itemId: string, markId: string) => void
  onConfirm: (itemId: string) => void
}

const reviewLabel: Record<ReviewStatus, { text: string; tone: 'good' | 'warn' | 'neutral' }> = {
  pending: { text: '待复核', tone: 'neutral' },
  confirmed: { text: '已确认', tone: 'good' },
  returned: { text: '退回复核', tone: 'warn' },
}

export default function ResultPanel({ result, live }: { result: Result; live?: LiveProps }) {
  return <div className="result-stack" data-testid="result">
    <section className="panel"><h2>{result.headline}</h2><p>{result.summary}</p><MetricsStrip metrics={result.metrics} /></section>
    <section className="panel"><PlotPanel plot={result.plot} />
      <ul className="findings">{result.findings.map(finding => {
        const marks = live ? live.manualMarks(finding.id) : []
        const review = live ? live.reviews(finding.id) : undefined
        const status = review ?? 'pending'
        return <li key={finding.id} className="finding-row">
          <div className="finding-body">
            <div className="finding-head">
              <h3>{finding.title}</h3>
              <StatusPill tone={finding.tone}>{finding.value}</StatusPill>
              {live && <StatusPill tone={reviewLabel[status].tone}>{reviewLabel[status].text}</StatusPill>}
            </div>
            {live
              ? <MaskedText source={finding.source} spans={finding.spans} marks={marks} reviewer={live.reviewer}
                  onMark={(start, end) => live.onMark(finding.id, start, end)}
                  onRemoveMark={markId => live.onRemoveMark(finding.id, markId)} />
              : <p>{finding.detail}</p>}
            {live && live.reviewer && status !== 'confirmed' &&
              <div className="actions action-row"><Button primary className="small-button" onClick={() => live.onConfirm(finding.id)}>确认本卷段</Button></div>}
          </div>
        </li>
      })}</ul>
    </section>
  </div>
}
