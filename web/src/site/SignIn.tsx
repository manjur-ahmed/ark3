import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Button, Code, ErrorText, Field, Input } from '../components/ui'
import { api, DASHBOARD_ENABLED } from '../lib/api'
import { useAction } from '../lib/hooks'
import { useSession } from '../lib/session'
import { CONTACT_EMAIL } from '../lib/site'

export function SignIn({ mode }: { mode: 'signin' | 'signup' }) {
  const { me, refresh } = useSession()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [newKey, setNewKey] = useState<string | null>(null)
  const action = useAction()

  if (!DASHBOARD_ENABLED) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <h1 className="text-2xl font-semibold">Private beta</h1>
        <p className="mt-3 text-ink-2">
          The ark3 dashboard is open to pilot customers who already hold API subscriptions they want to route. We’ll open sign-up here once the beta
          widens.
        </p>
        <p className="mt-3 text-ink-2">
          To join the pilot, email <a className="text-accent underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> with the APIs you use today.
        </p>
      </div>
    )
  }
  if (me && !newKey) return <Navigate to="/app" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const result = await action.run(() => api.post<{ gatewayKey?: string }>(mode === 'signup' ? '/auth/signup' : '/auth/login', { email, password }))
    if (!result) return
    if (result.gatewayKey) setNewKey(result.gatewayKey)
    else {
      await refresh()
      navigate('/app')
    }
  }

  if (newKey) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-2xl font-semibold">Your workspace is ready</h1>
        <p className="mt-3 text-ink-2">This is your first gateway key. It’s shown once and we store only a hash, so copy it somewhere safe now.</p>
        <div className="mt-4">
          <Code copy>{newKey}</Code>
        </div>
        <Button
          variant="primary"
          className="mt-6"
          onClick={async () => {
            await refresh()
            navigate('/app/platforms')
          }}
        >
          I’ve saved it, continue
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-semibold">{mode === 'signup' ? 'Create your workspace' : 'Sign in'}</h1>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" hint={mode === 'signup' ? 'At least 10 characters.' : undefined}>
          <Input
            type="password"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            required
            minLength={mode === 'signup' ? 10 : 1}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <ErrorText>{action.error}</ErrorText>
        <Button type="submit" variant="primary" pending={action.pending} className="w-full">
          {mode === 'signup' ? 'Create workspace' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-ink-2">
        {mode === 'signup' ? (
          <>
            Already have an account? <Link className="text-accent underline" to="/signin">Sign in</Link>
          </>
        ) : (
          <>
            New to ark3? <Link className="text-accent underline" to="/signup">Create a workspace</Link>
          </>
        )}
      </p>
    </div>
  )
}
