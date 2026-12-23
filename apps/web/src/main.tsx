import { StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { filterRestaurants, loadCatalogue } from './catalogue'
import { BrandMark, CuisineMark, PlateIllustration } from './Illustrations'
import { Icon } from './Icons'
import { ProfilePage } from './ProfilePage'
import { readSavedProfile } from '../../../packages/shared/src/profile'
import type { FoodProfile } from '../../../packages/shared/src/types'
import type { Catalogue, Restaurant } from './types'
import './styles.css'

function App() {
  const [profile, setProfile] = useState(() => {
    try { return readSavedProfile(localStorage.getItem('twiggy-food-profile')) }
    catch { return readSavedProfile(null) }
  })
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null)
  const [error, setError] = useState('')
  const [city, setCity] = useState(profile.city)
  const [cuisine, setCuisine] = useState('All cuisines')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Restaurant | null>(null)
  const [page, setPage] = useState<'catalogue' | 'profile' | 'log'>('catalogue')
  const [limit, setLimit] = useState(9)

  useEffect(() => {
    let active = true
    loadCatalogue().then((data) => { if (active) setCatalogue(data) })
      .catch(() => { if (active) setError('The catalogue could not be loaded. Please refresh to try again.') })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!selected) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setSelected(null) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [selected])

  const cities = useMemo(() => [...new Set(catalogue?.restaurants.map((r) => r.city) ?? [])].sort(), [catalogue])
  const cuisines = useMemo(() => [...new Set(catalogue?.restaurants.map((r) => r.cuisine) ?? [])].sort(), [catalogue])
  const matches = useMemo(() => filterRestaurants(catalogue?.restaurants ?? [], city, query, cuisine), [catalogue, city, query, cuisine])
  const menu = useMemo(() => catalogue?.dishes.filter((d) => d.restaurant_id === selected?.id) ?? [], [catalogue, selected])

  function saveProfile(next: FoodProfile) {
    try {
      localStorage.setItem('twiggy-food-profile', JSON.stringify(next))
      setProfile(next)
      setCity(next.city)
      setLimit(9)
      return true
    } catch {
      return false
    }
  }

  return <>
    <header className="site-header">
      <div className="header-inner">
        <button className="brand" onClick={() => setPage('catalogue')} aria-label="Twiggy Genie home">
          <span className="brand-mark"><BrandMark /></span>
          <span>Twiggy <strong>Genie</strong><small>FOOD DISCOVERY</small></span>
        </button>
        <nav className="nav" aria-label="Main navigation">
          <button className={page === 'catalogue' ? 'active' : ''} onClick={() => setPage('catalogue')}><Icon name="grid" size={16}/> Catalogue</button>
          <button className={page === 'profile' ? 'active' : ''} onClick={() => setPage('profile')}><Icon name="user" size={16}/> Profile</button>
          <button className={page === 'log' ? 'active' : ''} onClick={() => setPage('log')}><Icon name="book" size={16}/> Build log</button>
        </nav>
        <label className="city-select">
          <Icon name="pin" size={17}/>
          <span className="sr-only">Choose city</span>
          <select value={city} onChange={(e) => { setCity(e.target.value); setLimit(9); setPage('catalogue') }}>
            <option>All cities</option>
            {(cities.length ? cities : ['Bengaluru']).map((c) => <option key={c}>{c}</option>)}
          </select>
          <Icon name="chevron" size={15}/>
        </label>
      </div>
    </header>
    <main className="shell">
      {page === 'catalogue' ? <>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow hero-label"><span className="label-line"/> THE TWIGGY CATALOGUE</div>
            <h1>Find your next<br/><em>good meal.</em></h1>
            <p>Explore restaurants and dishes across six Indian cities.</p>
          </div>
          <div className="hero-art"><PlateIllustration /></div>
          <span className="hero-index">FIG. 01 &nbsp; / &nbsp; THE RICE PLATE</span>
        </section>
        <section className="catalogue-section" aria-labelledby="catalogue-heading">
          <div className="section-heading">
            <div><div className="eyebrow section-label">EXPLORE THE MENU</div><h2 id="catalogue-heading">Restaurants</h2></div>
            <span className="result-count">{matches.length} {matches.length === 1 ? 'restaurant' : 'restaurants'}</span>
          </div>
          <div className="filters">
            <label className="search-field"><Icon name="search"/><span className="sr-only">Search restaurants</span>
              <input value={query} onChange={(e) => { setQuery(e.target.value); setLimit(9) }} placeholder="Search restaurants or cuisines"/>
            </label>
            <label className="cuisine-select"><span className="sr-only">Filter by cuisine</span>
              <select value={cuisine} onChange={(e) => { setCuisine(e.target.value); setLimit(9) }}>
                <option>All cuisines</option>{cuisines.map((c) => <option key={c}>{c}</option>)}
              </select><Icon name="chevron" size={16}/>
            </label>
          </div>
          {error ? <p role="alert" className="empty">{error}</p> : !catalogue ? <p className="empty">Loading catalogue…</p> :
            matches.length === 0 ? <div className="empty">No restaurants match these filters. <button className="text-button" onClick={() => { setQuery(''); setCuisine('All cuisines'); setCity('All cities') }}>Clear filters</button></div> :
            <div className="restaurant-grid">
              {matches.slice(0, limit).map((r) => <button className="restaurant-card" key={r.id} onClick={() => setSelected(r)}>
                <div className="card-top"><CuisineMark cuisine={r.cuisine}/><span className="rating"><Icon name="star" size={14}/> {r.rating.toFixed(1)}</span></div>
                <h3>{r.name}</h3><p className="card-sub">{r.cuisine} <span>·</span> {r.city}</p>
                <div className="card-footer"><span className={r.is_open ? 'open-status' : 'closed-status'}><i/>{r.is_open ? 'Open' : 'Closed'}</span>
                  <span className="menu-link">View menu <Icon name="arrow" size={15}/></span></div>
              </button>)}
            </div>}
          {matches.length > limit && <button className="load-more" onClick={() => setLimit((n) => n + 9)}>Show more restaurants <Icon name="arrow" size={16}/></button>}
        </section>
      </> : page === 'profile' ? <ProfilePage profile={profile} onSave={saveProfile}/> : <BuildLog/>}
    </main>
    <footer className="site-footer"><span>Twiggy Genie</span><span>Catalogue · Day 02</span></footer>
    {selected && <div className="overlay" onMouseDown={() => setSelected(null)}>
      <section className="menu-panel" role="dialog" aria-modal="true" aria-labelledby="menu-title" onMouseDown={(e) => e.stopPropagation()}>
        <div className="panel-top"><span className="eyebrow">RESTAURANT MENU</span>
          <button className="icon-button" autoFocus onClick={() => setSelected(null)} aria-label="Close menu"><Icon name="close"/></button></div>
        <CuisineMark cuisine={selected.cuisine}/>
        <h2 id="menu-title">{selected.name}</h2>
        <p className="panel-sub">{selected.cuisine} · {selected.city} · {selected.open_hours}</p>
        <div className="menu-list">{menu.map((d) => <article className="dish" key={d.id}>
          <div><h3>{d.name}</h3><p>{d.veg_type === 'nonveg' ? 'Non-veg' : d.veg_type === 'egg' ? 'Egg' : 'Veg'} · {d.prep_minutes} min prep · Spice {d.spice_level}/5</p></div>
          <strong>₹{d.price}</strong>
        </article>)}</div>
      </section>
    </div>}
  </>
}

function BuildLog() {
  const steps = [
    ['01', 'Setup and catalogue', 'Dataset imported, typed catalogue and restaurant menus available.', true],
    ['02', 'Profiles', 'Food preferences and delivery details saved in the browser. Account integration remains pending.', false],
    ['03', 'Commerce', 'Build search, carts and the order lifecycle.', false],
    ['04', 'MCP tools', 'Connect the commerce tools to the MCP interface.', false],
    ['05', 'Genie chat', 'Add streaming conversation, tool activity and a live cart.', false],
    ['06', 'Evals and release', 'Run the sample intents, document results and deploy.', false],
  ] as const
  return <section className="log-page">
    <div className="eyebrow section-label">PROJECT JOURNAL</div><h1>Build log</h1>
    <p className="log-intro">Daily milestones for Twiggy Genie.</p>
    <div className="log-list">{steps.map(([number, title, description, done]) => <article className="log-row" key={number}>
      <span className="log-number">{number}</span><div><h2>{title}</h2><p>{description}</p></div>
      <span className="log-status">{done ? 'Complete' : 'Planned'}</span>
    </article>)}</div>
  </section>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
