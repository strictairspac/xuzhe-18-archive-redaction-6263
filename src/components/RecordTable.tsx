import type { Field, Item, ReviewStatus } from '../core/types'
import { Button, StatusPill } from '../library'

const reviewTone: Record<ReviewStatus, { text: string; tone: 'good' | 'warn' | 'neutral' }> = {
  pending: { text: '待复核', tone: 'neutral' },
  confirmed: { text: '已确认', tone: 'good' },
  returned: { text: '退回复核', tone: 'warn' },
}

export default function RecordTable({ items, fields, editable, onEdit, reviews }: {
  items: Item[]; fields: Field[]; editable: boolean; onEdit: (item: Item) => void
  reviews?: Record<string, ReviewStatus>
}) {
  if (!items.length) return <div className="empty">没有符合条件的记录。请调整搜索或分组。</div>
  return <div className="table-scroll"><table aria-label="业务记录">
    <thead><tr><th scope="col">记录名称</th><th scope="col">分组</th>
      {fields.map(field => <th scope="col" key={field.key}>{field.label} {field.unit && <small>{field.unit}</small>}</th>)}
      <th scope="col">备注</th>{reviews && <th scope="col">复核状态</th>}{editable && <th scope="col">操作</th>}
    </tr></thead>
    <tbody>{items.map(item => <tr key={item.id}><th scope="row">{item.name}</th><td>{item.group}</td>
      {fields.map(field => <td key={field.key}>{item.values[field.key]}</td>)}<td>{item.note || '—'}</td>
      {reviews && <td>{reviews[item.id] ? <StatusPill tone={reviewTone[reviews[item.id]!].tone}>{reviewTone[reviews[item.id]!].text}</StatusPill> : <span className="muted">未演算</span>}</td>}
      {editable && <td><Button className="small-button" onClick={() => onEdit(item)} aria-label={'编辑 ' + item.name}>编辑</Button></td>}
    </tr>)}</tbody>
  </table></div>
}
