import { publicationCheck } from '../domain/publication'
import type { Handoff, Snapshot } from './types'
import { meta } from './workspace'

export function exportHandoff(run: Snapshot, handoff: Handoff | undefined, context?: { revision: number; hasReturned: boolean }) {
  if (!handoff || publicationCheck(run, context)) return
  // 已签发凭证再次导出：遮盖文字和坐标沿用签发时冻结的那一版
  const frozen = handoff.frozen ?? {
    at: run.at,
    handoffAt: handoff.at,
    preview: run.result.findings.map(({ detail, value }, index) => ({ order: index + 1, text: detail, intervals: value })),
  }
  const text = JSON.stringify({ workspace: meta.title, ...frozen }, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
