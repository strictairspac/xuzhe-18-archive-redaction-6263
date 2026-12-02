export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'

/** 码点级半开区间（start、end 均为 Unicode 码点下标，从 0 起算） */
export type TextSpan = { start: number; end: number; labels: string[] }

/** 复核员圈选原文补盖的人工标记，区间为从 0 起算的 Unicode 码点半开区间 */
export type ManualMark = {
  id: string
  start: number
  end: number
  /** 圈选时的原文，改稿后用于重定位 */
  excerpt: string
  /** 改稿后无法唯一找回原处时为 true，该卷段退回复核，存疑标记不参与遮盖 */
  doubtful?: boolean
  reason?: string
}

/** 卷段级复核状态：待复核 / 已确认 / 改稿后退回复核 */
export type ReviewStatus = 'pending' | 'confirmed' | 'returned'

/** 预演发现，spans/source 为结构化区间与原文，用于页面上的圈选补盖与位置复核 */
export type Finding = {
  id: string
  title: string
  detail: string
  value: string
  tone: Tone
  source: string
  spans: TextSpan[]
  doubtfulCount: number
}
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack' }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = {
  id: string
  at: string
  scenario: string
  parameters: Parameters
  inputs: string[]
  /** 本次演算覆盖的卷段 id，人工标记与版本号都按卷段绑定 */
  itemIds: string[]
  /** 演算基于的改稿版本；卷段或人工标记变更后版本号递增，旧演算的签发随之失效 */
  revision: number
  result: Result
}
export type Handoff = {
  runId: string
  at: string
  note: string
  /** 签发那一刻冻结的遮盖预览与坐标，重复导出沿用此版本 */
  frozen?: FrozenExport
}
/** 冻结进交接凭证的内容，结构与导出 JSON 保持一致，不含源记录与规则原词 */
export type FrozenExport = {
  at: string
  handoffAt: string
  preview: { order: number; text: string; intervals: string }[]
}
export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  role: Role
  /** 卷段 id -> 人工补盖标记 */
  manualMarks: Record<string, ManualMark[]>
  /** 卷段 id -> 复核确认状态 */
  reviews: Record<string, ReviewStatus>
  /** 改稿版本号，卷段保存/删除或人工标记变动时递增 */
  revision: number
}
