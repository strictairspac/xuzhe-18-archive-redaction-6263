import { evaluate } from '../domain/analysis'
import type { Item, ManualMark, Parameters, Snapshot } from './types'

export function createSnapshot(items: Item[], values: Parameters, scenario: string, manualMarks: Record<string, ManualMark[]>, revision: number): Snapshot {
  const inputs = items.map(item => item.name + ' · ' + item.id)
  const parameters = { ...values }
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    scenario, parameters, inputs,
    itemIds: items.map(item => item.id),
    revision,
    result: evaluate(items, parameters, manualMarks),
  }
}
