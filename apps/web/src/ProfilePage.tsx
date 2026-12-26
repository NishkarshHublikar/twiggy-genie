import { useEffect, useState } from 'react'
import type { FoodProfile } from '../../../packages/shared/src/types'
import { dietOptions, profileAllergens, profileCities, profileErrors } from '../../../packages/shared/src/profile'
import { authRequest, issueEvalToken, type AccountUser, type EvalTokenResponse } from './demo'
import { Icon } from './Icons'

export function ProfilePage({ profile, user, mcpUrl, onSave, onAuthChange, accountOnly = false, initialAuthMode = 'login' }: {
  profile: FoodProfile
  user: AccountUser | null
  mcpUrl?: string
  onSave: (profile: FoodProfile) => Promise<boolean>
  onAuthChange: () => Promise<void>
  accountOnly?: boolean
  initialAuthMode?: 'login' | 'signup'
}) {
  const [draft, setDraft] = useState<FoodProfile>({ ...profile, allergens: [...profile.allergens] })
  const [errors, setErrors] = useState<string[]>([])
  const [saved, setSaved] = useState(false)

  const [authMode, setAuthMode] = useState<'login' | 'signup'>(initialAuthMode)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)

  const [evalToken, setEvalToken] = useState<EvalTokenResponse | null>(null)
  const [evalBusy, setEvalBusy] = useState(false)
  const [evalError, setEvalError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setDraft({ ...profile, allergens: [...profile.allergens] })
  }, [profile])

  function update(next: Partial<FoodProfile>) {
    setDraft((current) => ({ ...current, ...next }))
    setSaved(false)
    setErrors([])
  }

  function toggleAllergen(allergen: string) {
    update({ allergens: draft.allergens.includes(allergen)
      ? draft.allergens.filter((item) => item !== allergen)
      : [...draft.allergens, allergen] })
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const normalized = { ...draft, address: draft.address.trim() }
    const issues = profileErrors(normalized)
    setErrors(issues)
    if (issues.length) return
    if (!await onSave(normalized)) {
      setErrors(['Unable to save these preferences. Please try again.'])
      return
    }
    setDraft(normalized)
    setSaved(true)
  }

  async function submitAuth(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAuthError('')
    setAuthBusy(true)
    try {
      if (authMode === 'signup') {
        await authRequest('signup', { name: name.trim(), email: email.trim(), password, profile: draft })
      } else {
        await authRequest('login', { email: email.trim(), password })
      }
      setPassword('')
      setEvalToken(null)
      await onAuthChange()
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Authentication failed.')
    } finally {
      setAuthBusy(false)
    }
  }

  async function signOut() {
    setAuthBusy(true)
    setAuthError('')
    try {
      await authRequest('logout', {})
      setEvalToken(null)
      await onAuthChange()
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Unable to sign out.')
    } finally {
      setAuthBusy(false)
    }
  }

  async function generateToken() {
    setEvalBusy(true)
    setEvalError('')
    setCopied(false)
    try {
      setEvalToken(await issueEvalToken('ui-mcp-client'))
    } catch (error) {
      setEvalError(error instanceof Error ? error.message : 'Unable to generate token.')
    } finally {
      setEvalBusy(false)
    }
  }

  async function copyToken() {
    if (!evalToken) return
    try {
      await navigator.clipboard.writeText(evalToken.token)
      setCopied(true)
    } catch {
      setEvalError('Select and copy the token manually.')
    }
  }

  return <section className={accountOnly ? 'profile-page account-screen' : 'profile-page'}>
    {!accountOnly && <>
    <div className="eyebrow section-label">YOUR SETTINGS</div>
    <h1>Account &amp; profile</h1>
    <p className="profile-intro">
      {user
        ? `Signed in as ${user.name} (${user.email}). Your profile, delivery address, cart, orders and Genie history are persisted privately to your account.`
        : 'Currently viewing the shared demo workspace. Create an account or sign in to save your profile, delivery address, cart and orders privately.'}
    </p>
    </>}

    <div className="account-card">
      <div className="account-header">
        <div>
          <div className="eyebrow section-label">ACCOUNT</div>
          <h2>{user ? user.name : authMode === 'login' ? 'Sign in' : 'Create account'}</h2>
        </div>
        {user ? (
          <button className="text-button" disabled={authBusy} onClick={() => void signOut()}>Sign out</button>
        ) : (
          <div className="auth-switch">
            <button type="button" className={authMode === 'login' ? 'active' : ''} onClick={() => { setAuthMode('login'); setAuthError('') }}>Sign in</button>
            <button type="button" className={authMode === 'signup' ? 'active' : ''} onClick={() => { setAuthMode('signup'); setAuthError('') }}>Sign up</button>
          </div>
        )}
      </div>

      {user ? (
        <div className="account-meta">
          <p className="panel-sub">{user.email} · Private workspace active</p>
          <div className="mcp-token-box">
            <div className="mcp-token-head">
              <div>
                <strong>Remote MCP access</strong>
                <p className="panel-sub">Endpoint: <code>{mcpUrl ?? `${window.location.origin}/mcp`}</code></p>
              </div>
              <button type="button" className="text-button" disabled={evalBusy} onClick={() => void generateToken()}>
                {evalBusy ? 'Generating…' : 'Issue Bearer token'}
              </button>
            </div>
            {evalError && <p className="form-errors" role="alert">{evalError}</p>}
            {evalToken && (
              <div className="token-result" role="status">
                <code>{evalToken.token}</code>
                <button type="button" className="text-button" onClick={() => void copyToken()}>{copied ? 'Copied' : 'Copy'}</button>
                <p className="panel-sub">Expires {new Date(evalToken.expires_at).toLocaleString()}. Use as <code>Authorization: Bearer &lt;token&gt;</code>.</p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submitAuth} noValidate>
          <div className="profile-fields">
            {authMode === 'signup' && (
              <label className="form-field">Full name
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name"/>
              </label>
            )}
            <label className="form-field">Email
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email"/>
            </label>
            <label className="form-field">Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}/>
            </label>
          </div>
          {authError && <div className="form-errors" role="alert"><p>{authError}</p></div>}
          <div className="profile-actions">
            <button className="primary-button" disabled={authBusy} type="submit">
              {authBusy ? 'Working…' : authMode === 'login' ? 'Sign in' : 'Create account'} <Icon name="arrow" size={16}/>
            </button>
          </div>
        </form>
      )}
    </div>

    {!accountOnly && <form className="profile-form" onSubmit={submit} noValidate>
      <fieldset className="profile-section">
        <legend><span className="profile-step">01</span> Delivery details</legend>
        <div className="profile-fields">
          <label className="form-field">City
            <select value={draft.city} onChange={(e) => update({ city: e.target.value })}>
              {profileCities.map((city) => <option key={city}>{city}</option>)}
            </select>
          </label>
          <label className="form-field">Delivery address
            <input value={draft.address} onChange={(e) => update({ address: e.target.value })} placeholder="House number, street and area" autoComplete="street-address"/>
          </label>
        </div>
      </fieldset>
      <fieldset className="profile-section">
        <legend><span className="profile-step">02</span> Food preferences</legend>
        <div className="profile-fields">
          <label className="form-field">Diet
            <select value={draft.diet} onChange={(e) => update({ diet: e.target.value as FoodProfile['diet'] })}>
              {dietOptions.map((diet) => <option key={diet.value} value={diet.value}>{diet.label}</option>)}
            </select>
          </label>
          <label className="form-field">Default budget (₹)
            <input type="number" min="1" step="1" value={draft.budget || ''} onChange={(e) => update({ budget: Number(e.target.value) })}/>
          </label>
        </div>
        <div className="allergen-heading">Allergens <span>Select all that apply</span></div>
        <div className="allergen-options">
          {profileAllergens.map((allergen) => <label className={draft.allergens.includes(allergen) ? 'allergen selected' : 'allergen'} key={allergen}>
            <input type="checkbox" checked={draft.allergens.includes(allergen)} onChange={() => toggleAllergen(allergen)}/>
            {allergen === 'tree_nut' ? 'Tree nut' : allergen[0].toUpperCase() + allergen.slice(1)}
          </label>)}
        </div>
      </fieldset>
      {errors.length > 0 && <div className="form-errors" role="alert">{errors.map((error) => <p key={error}>{error}</p>)}</div>}
      <div className="profile-actions">
        <button className="primary-button" type="submit">Save profile <Icon name="arrow" size={16}/></button>
        {saved && <span role="status" className="save-status">Profile saved{user ? ' to your account.' : '.'}</span>}
      </div>
    </form>}
  </section>
}
