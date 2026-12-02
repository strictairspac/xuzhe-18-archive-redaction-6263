import type { FrozenExport, Handoff, Snapshot } from '../core/types'

type CheckContext = {
  /** 当前工作区的改稿版本号 */
  revision: number
  /** 是否存在退回复核（含存疑选区）的卷段 */
  hasReturned: boolean
}

export function publicationCheck(run: Snapshot, context?: CheckContext) {
  const { scope, contacts, references } = run.parameters
  if (scope !== '公开候选' || contacts !== '遮盖' || references !== '遮盖') {
    return '内部校读方案只能在浏览器内复核。签发前请选择公开候选，并启用联络方式和登记码两项遮盖。'
  }
  if (!run.result.findings.length) return '请先生成包含公开候选卷段的遮盖预览。'
  if (context && run.revision !== context.revision) {
    return '这份演算基于旧稿：之后卷段或人工圈选已经改动，旧稿的签发请求失效并被拒绝。请用当前版本重新生成遮盖预览。'
  }
  if (context?.hasReturned) {
    return '有卷段改稿后无法唯一找回原处，已单独退回复核。请先重新圈选存疑选区并确认这些卷段。'
  }
  return ''
}

export function publicationExport(run: Snapshot, handoff: Handoff) {
  return {
    at: run.at,
    handoffAt: handoff.at,
    preview: run.result.findings.map(({ detail, value }, index) => ({
      order: index + 1,
      text: detail,
      intervals: value,
    })),
  }
}

/** 签发那一刻冻结遮盖文字与坐标；已签发凭证再次导出始终沿用这一版 */
export function freezeExport(run: Snapshot, handoff: Handoff): FrozenExport {
  return {
    at: run.at,
    handoffAt: handoff.at,
    preview: run.result.findings.map(({ detail, value }, index) => ({
      order: index + 1,
      text: detail,
      intervals: value,
    })),
  }
}
