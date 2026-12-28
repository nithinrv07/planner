import { useState } from 'react'
import { archive } from '../lib/calc.js'
import { ARCHIVE } from '../lib/constants.js'
import { fmt, isDate } from '../lib/dates.js'
import { useStore } from '../lib/store.jsx'
import { useDialog } from './ItemDialog.jsx'
import { Button, Empty, Heading, Item, List, Tag } from './ui.jsx'

const PAGE = 30
const when = (d) => fmt(d, { day: 'numeric', month: 'short', year: 'numeric' })

export function Archive() {
  const { data, now, ready, patch, notify } = useStore()
  const { edit } = useDialog()
  const [group, setGroup] = useState('all')
  const [q, setQ] = useState('')
  const [size, setSize] = useState(PAGE)
  const all = archive(data, now)
  const find = q.trim().toLowerCase()
  const found = all.filter((x) => (group === 'all' || x.group === group) && `${x.title} ${x.sub} ${x.text || ''}`.toLowerCase().includes(find))
  const count = (k) => (k === 'all' ? all.length : all.filter((x) => x.group === k).length)
  const putBack = async (x) => {
    if (await patch(x.group, x.id, x.back)) notify('Put back', () => patch(x.group, x.id, x.undo))
  }

  return (
    <section id="archive" className="scroll-mt-20">
      <Heading title="Archive">
        <input type="search" className="field max-w-55" aria-label="Search the archive" placeholder="Search" value={q} onChange={(e) => { setQ(e.target.value); setSize(PAGE) }} />
      </Heading>
      <p className="mb-3 text-mute">Everything finished, dropped or past. Nothing here sends alerts.</p>
      <div className="mb-3.5 flex flex-wrap gap-2">
        {Object.entries({ all: ['All'], ...ARCHIVE }).map(([k, [label]]) => (
          <button key={k} aria-pressed={group === k} onClick={() => { setGroup(k); setSize(PAGE) }} className="min-h-11 rounded-full bg-soft px-3.5 font-semibold aria-pressed:bg-ink aria-pressed:text-bg">
            {label} {count(k)}
          </button>
        ))}
      </div>
      {found.length ? (
        <List>
          {found.slice(0, size).map((x) => (
            <Item key={`${x.group}/${x.id}`} className="flex-wrap">
              <div className="min-w-50 flex-1">
                <Tag tone={ARCHIVE[x.group][1]}>{ARCHIVE[x.group][0]}</Tag>
                <p className="font-semibold wrap-anywhere">{x.title}</p>
                <p className="text-sm text-mute">{[x.sub, isDate(x.date) && when(x.date)].filter(Boolean).join(', ')}</p>
                {x.text && (
                  <details>
                    <summary className="min-h-8">Read</summary>
                    <p className="wrap-anywhere whitespace-pre-wrap">{x.text}</p>
                  </details>
                )}
              </div>
              <div className="flex gap-2">
                {x.back && <Button onClick={() => putBack(x)} aria-label={`Put back ${x.title}`}>Put back</Button>}
                {x.form && <Button onClick={() => edit(x.form, x.id)} aria-label={`Open ${x.title}`}>Open</Button>}
              </div>
            </Item>
          ))}
        </List>
      ) : (
        <Empty ready={ready}>{find ? 'Nothing in the archive matches that search.' : 'Nothing here yet. Finished and past items will move here.'}</Empty>
      )}
      {found.length > size && <Button className="mt-3" onClick={() => setSize(size + PAGE)}>Show more</Button>}
    </section>
  )
}
