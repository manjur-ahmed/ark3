import { XCircle } from 'lucide-react'
import { useState } from 'react'
import { Dialog } from '../components/Dialog'
import { CardButton, CardTextarea, GradientPanel } from '../components/SplitCard'
import { ErrorText } from '../components/ui'
import { api } from '../lib/api'
import { useAction } from '../lib/hooks'
import { KeyForm, MissingKeys, PLATFORMS, PlatformCount, platformOf, useMissingPlatforms, type PlatformDef } from './Onboarding'

// "Add new APIs" on a group: the same paste-your-links card as onboarding's API links step, in a
// pop-up. Like onboarding, the pages are read (and retried) in the background, then functions are
// built: existing functions are kept, new APIs join them or become new functions.

export function AddApisDialog({ groupId, open, onClose, onStarted }: { groupId: string; open: boolean; onClose: () => void; onStarted: () => void }) {
  const [links, setLinks] = useState('')
  const [unrecognised, setUnrecognised] = useState<string[]>([])
  const action = useAction()
  const urls = [
    ...new Set(
      links
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    ),
  ]
  const counts = urls.reduce<Record<string, number>>((acc, u) => ((acc[platformOf(u)] = (acc[platformOf(u)] ?? 0) + 1), acc), {})
  // Links to a platform without a key: connect it here first (its key form replaces the panel on the right).
  const { missing, reload } = useMissingPlatforms(urls)
  const [connecting, setConnecting] = useState<PlatformDef['id'] | null>(null)
  const connectingPlatform = missing.find((p) => p.id === connecting)

  const submit = () =>
    void action.run(async () => {
      const bad = urls.filter((u) => platformOf(u) === 'other')
      setUnrecognised(bad)
      if (bad.length) return
      await api.post('/control/quickstart/build', { groupId, links: urls })
      setLinks('')
      onStarted()
      onClose()
    })

  return (
    <Dialog open={open} onClose={onClose} title="Add new APIs">
      <div className="theme-paper grid grid-cols-[minmax(0,1fr)] md:grid-cols-2">
        <div className="flex flex-col p-6">
          <CardTextarea
            label="API links"
            note="Use each API’s page on RapidAPI, Zyla or API.market, not a request URL."
            rows={8}
            wrap="off"
            autoFocus
            spellCheck={false}
            value={links}
            onChange={(e) => {
              setLinks(e.target.value)
              setUnrecognised([])
            }}
            placeholder={'https://rapidapi.com/provider/api/first-api\nhttps://rapidapi.com/provider/api/second-api'}
            hint="One link per line."
            className="font-mono text-[13px]"
          />
          {unrecognised.length > 0 && (
            <ul className="mt-4 space-y-1.5 text-sm text-bad">
              {unrecognised.map((u) => (
                <li key={u} className="flex gap-2">
                  <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="min-w-0">
                    <span className="break-all">{u}</span> isn’t a link to an API page on RapidAPI, Zyla or API.market.
                  </span>
                </li>
              ))}
            </ul>
          )}
          <MissingKeys platforms={missing} urls={urls} connecting={connectingPlatform ? connecting : null} onConnect={setConnecting} />
          <ErrorText>{action.error}</ErrorText>
          <div className="min-h-6 flex-1" />
          <CardButton type="button" pending={action.pending} disabled={urls.length === 0 || missing.length > 0} onClick={submit}>
            Add APIs
          </CardButton>
        </div>
        <aside className="relative">
          {connectingPlatform ? (
            <KeyForm
              platform={connectingPlatform}
              conn={undefined}
              removing={false}
              onCancelRemove={() => undefined}
              onRemoved={async () => undefined}
              onDone={async () => {
                await reload()
                setConnecting(null)
              }}
            />
          ) : (
            <GradientPanel>
              <p className="font-display text-2xl leading-[1.15]">Paste the APIs you subscribe to.</p>
              <p className="mt-4 text-[15px] leading-relaxed text-white/90">
                ark3 reads each API’s page, then builds functions in the background. Your existing functions are kept; a new API that does the same
                job becomes another source for them.
              </p>
              <ul className="mt-6 space-y-2" aria-label="Links per platform">
                {PLATFORMS.map((p) => (
                  <PlatformCount key={p.id} name={p.name} count={counts[p.id] ?? 0} note={p.available ? undefined : 'Soon'} />
                ))}
                {counts.other ? <PlatformCount name="Not recognised" count={counts.other} /> : null}
              </ul>
            </GradientPanel>
          )}
        </aside>
      </div>
    </Dialog>
  )
}
