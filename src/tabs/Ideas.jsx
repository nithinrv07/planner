import { useState } from 'react'
import { useDialog } from '../components/ItemDialog.jsx'
import { QuickAdd } from '../components/QuickAdd.jsx'
import { Button, Empty, Heading, Item, List, Tag } from '../components/ui.jsx'
import { ideasToReview, list, parseIdea } from '../lib/calc.js'
import { fmt, isDate } from '../lib/dates.js'
import { newId, useStore } from '../lib/store.jsx'

function Idea({ idea: i, review }) {
  const { now, patch, notify } = useStore()
  const { edit, add } = useDialog()
  const start = () =>
    add('project', {
      ideaId: i.id,
      preset: { kind: 'personal', name: i.text.slice(0, 80), notes: i.text.length > 80 ? i.text : '', tags: i.tags || [] },
    })
  const drop = async () => {
    if (await patch('ideas', i.id, { status: 'dropped', droppedOn: now }))
      notify('Moved to the archive', () => patch('ideas', i.id, { status: i.status || 'open', droppedOn: '' }))
  }
  return (
    <Item className="flex-wrap">
      <div className="min-w-50 flex-1">
        <strong className="font-semibold wrap-anywhere whitespace-pre-wrap">{i.text}</strong>
        <p className="text-sm text-mute">
          {isDate(i.created) && `Saved ${fmt(i.created)} `}
          {(i.tags || []).map((t) => `#${t}`).join(' ')}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {review ? (
          <Button onClick={() => patch('ideas', i.id, { reviewed: now })}>Keep</Button>
        ) : (
          <Button onClick={() => edit('idea', i.id)}>Edit</Button>
        )}
        {i.status === 'started' ? <Tag tone="proj">Started</Tag> : <Button look="dark" onClick={start}>Start</Button>}
        <Button onClick={drop}>Drop</Button>
      </div>
    </Item>
  )
}

export default function Ideas() {
  const { data, now, ready, save, notify } = useStore()
  const [q, setQ] = useState('')
  const review = ideasToReview(data, now)
  const find = q.trim().toLowerCase().replace(/^#/, '')
  const shown = list(data.ideas)
    .filter((i) => i.status !== 'dropped' && `${i.text} ${(i.tags || []).join(' ')}`.toLowerCase().includes(find))
    .sort((a, b) => (b.created || '').localeCompare(a.created || '') || b.id.localeCompare(a.id))
  const add = async (line) => {
    const ok = await save('ideas', newId(), { ...parseIdea(line), status: 'open', created: now })
    if (ok) notify('Idea saved')
    return ok
  }

  return (
    <div className="grid grid-cols-1 gap-8">
      <section className="rounded-[28px] bg-idea p-6 text-on">
        <h1 className="mb-3 text-[clamp(32px,5vw,42px)]">Catch the idea first</h1>
        <QuickAdd mic label="New idea" placeholder="One line is enough. Add #tags if you like" action="Save idea" short="Save" onAdd={add} />
      </section>
      {review.length > 0 && (
        <section>
          <Heading title="Worth another look" />
          <List>{review.map((i) => <Idea key={i.id} idea={i} review />)}</List>
        </section>
      )}
      <section>
        <Heading title="All ideas">
          <input type="search" className="field max-w-55" aria-label="Search ideas" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </Heading>
        {shown.length ? <List>{shown.map((i) => <Idea key={i.id} idea={i} />)}</List> : <Empty ready={ready}>{find ? 'No idea matches that search.' : 'No ideas saved yet.'}</Empty>}
      </section>
    </div>
  )
}
