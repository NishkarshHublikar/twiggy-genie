import { useState } from 'react'
import type { FoodProfile } from '../../../packages/shared/src/types'
import { dietOptions, profileAllergens, profileCities, profileErrors } from '../../../packages/shared/src/profile'
import { Icon } from './Icons'

export function ProfilePage({ profile, onSave }: {
  profile: FoodProfile
  onSave: (profile: FoodProfile) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<FoodProfile>({ ...profile, allergens: [...profile.allergens] })
  const [errors, setErrors] = useState<string[]>([])
  const [saved, setSaved] = useState(false)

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
      setErrors(['Your browser could not save these preferences. Please try again.'])
      return
    }
    setDraft(normalized)
    setSaved(true)
  }

  return <section className="profile-page">
    <div className="eyebrow section-label">YOUR SETTINGS</div>
    <h1>Food profile</h1>
    <p className="profile-intro">Food preferences are shared in the local demo. Your address stays in this browser.</p>
    <form className="profile-form" onSubmit={submit} noValidate>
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
        {saved && <span role="status" className="save-status">Profile saved.</span>}
      </div>
    </form>
  </section>
}
