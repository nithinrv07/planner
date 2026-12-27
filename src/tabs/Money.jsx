import { useState } from 'react'
import { useDialog } from '../components/ItemDialog.jsx'
import { QuickAdd } from '../components/QuickAdd.jsx'
import { Bar, Button, Empty, Heading, Item, List } from '../components/ui.jsx'
import { list, money, moneyWarning, parseSpend, rupees } from '../lib/calc.js'
import { CATEGORIES } from '../lib/constants.js'
import { addDays, addMonths, fmt, fmtMonth } from '../lib/dates.js'
import { newId, useStore } from '../lib/store.jsx'

const detail = (s) => (s.kind === 'in' ? ', money in' : s.kind === 'lent' ? (s.settled ? ', paid back' : ', owed to you') : '')

function ThisMonth({ m }) {
  const { budget } = useDialog()
  const warning = moneyWarning(m)
  const bills = m.settings.bills || []
  return (
    <section>
      <Heading title="This month"><Button onClick={budget}>{m.hasBudget ? 'Edit budget' : 'Set budget'}</Button></Heading>
      {m.hasBudget ? (
        <>
          <dl className="mb-3.5 grid grid-cols-3 gap-3">
            {[['spent', m.out], ['left to spend', m.left], ['set aside', m.setAside]].map(([label, n]) => (
              <div key={label} className="flex flex-col-reverse justify-end">
                <dt>{label}</dt>
                <dd className="font-head text-[clamp(22px,4vw,34px)] leading-tight font-bold">{rupees(n)}</dd>
              </div>
            ))}
          </dl>
          <Bar percent={m.percent} hot={m.percent >= 80} />
          {warning && <p className="mt-2 font-semibold">{warning}</p>}
          {bills.length > 0 && (
            <p className="mt-2 text-mute">
              Bills set aside: {bills.map((b) => `${b.name} ${rupees(+b.amount || 0)}${b.day ? ` on day ${b.day}` : ''}`).join(', ')}. Do not log these again as spends.
            </p>
          )}
        </>
      ) : (
        <p className="text-mute">Your budget, savings goal and bills go here.</p>
      )}
    </section>
  )
}

export default function Money() {
  const { data, now, ready, save, patch, del, notify } = useStore()
  const { edit } = useDialog()
  const [offset, setOffset] = useState(0)
  const m = money(data, now)
  const month = addMonths(now.slice(0, 7), offset)
  const shown = money(data, now, month).spends.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  const byCategory = CATEGORIES.map((c) => [c, shown.filter((s) => s.kind === 'out' && (s.cat || 'Other') === c).reduce((a, s) => a + (+s.amount || 0), 0)])
    .filter((x) => x[1])
    .sort((a, b) => b[1] - a[1])
  const biggest = list(data.spends)
    .filter((s) => s.kind === 'out' && s.date > addDays(now, -7) && s.date <= now)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)

  const add = async (line) => {
    const spend = parseSpend(line)
    if (!spend.amount) {
      notify('Add the amount too, like 120 lunch')
      return false
    }
    const id = newId()
    const ok = await save('spends', id, { ...spend, kind: 'out', date: now })
    if (ok) {
      setOffset(0)
      notify(`${rupees(spend.amount)} saved under ${spend.cat}`, () => del('spends', id))
    }
    return ok
  }

  return (
    <div className="grid gap-8">
      <section className="rounded-[28px] bg-money p-6 text-on">
        <p className="font-semibold">Safe to spend today</p>
        <h1 className="mt-0.5 mb-1 text-[clamp(48px,9vw,72px)]">{m.hasBudget ? rupees(m.safe) : '₹'}</h1>
        <p className="mb-3.5">
          {!ready ? 'Loading'
            : !m.hasBudget ? 'Set your monthly budget to see this number.'
            : m.safe < 0 ? `You have gone past today's share by ${rupees(-m.safe)}. Tomorrow's number will shrink to match.`
            : `${rupees(m.spentToday)} spent today. ${m.daysLeft} day${m.daysLeft === 1 ? '' : 's'} left this month, counting today.`}
        </p>
        <QuickAdd mic label="New spend" placeholder="120 lunch, or bus ku 40 rupees" action="Add spend" onAdd={add} />
      </section>
      <ThisMonth m={m} />
      <div className="grid gap-8 md:grid-cols-2">
        <section>
          <Heading title="Where it went" />
          {byCategory.length ? (
            byCategory.map(([c, n]) => (
              <div key={c} className="grid grid-cols-[110px_1fr_76px] items-center gap-2.5 py-1.5">
                <span>{c}</span>
                <Bar percent={(n / byCategory[0][1]) * 100} />
                <span className="text-right">{rupees(n)}</span>
              </div>
            ))
          ) : (
            <Empty ready={ready}>Your spending by category will show here.</Empty>
          )}
        </section>
        <section>
          <Heading title="Biggest in the last 7 days" />
          {biggest.length ? (
            <List>{biggest.map((s) => <Item key={s.id}><span className="min-w-0 flex-1 wrap-anywhere">{s.note}</span><strong>{rupees(s.amount)}</strong></Item>)}</List>
          ) : (
            <Empty ready={ready}>No spends in the last 7 days.</Empty>
          )}
        </section>
      </div>
      <section>
        <Heading title={fmtMonth(month)}>
          <div className="flex gap-2">
            <Button onClick={() => setOffset(offset - 1)} aria-label="Previous month">Back</Button>
            <Button onClick={() => setOffset(offset + 1)} aria-label="Next month">Next</Button>
          </div>
        </Heading>
        {shown.length ? (
          <List>
            {shown.map((s) => (
              <Item key={s.id} className="flex-wrap">
                <div className="min-w-35 flex-1">
                  <strong className="font-semibold wrap-anywhere">{s.note}</strong>
                  <p className="text-sm text-mute">{fmt(s.date)}{detail(s)}</p>
                </div>
                {s.kind === 'out' && (
                  <select className="field w-auto" aria-label={`Category for ${s.note}`} value={s.cat || 'Other'} onChange={(e) => patch('spends', s.id, { cat: e.target.value })}>
                    {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                )}
                {s.kind === 'lent' && !s.settled && <Button onClick={() => patch('spends', s.id, { settled: true })}>Paid back</Button>}
                <strong>{s.kind === 'in' && '+'}{rupees(s.amount)}</strong>
                <Button onClick={() => edit('spend', s.id)} aria-label={`Edit ${s.note}`}>Edit</Button>
              </Item>
            ))}
          </List>
        ) : (
          <Empty ready={ready}>No spends this month.</Empty>
        )}
      </section>
      <p className="text-sm text-mute">Never save card numbers, bank details or your UPI PIN here.</p>
    </div>
  )
}
