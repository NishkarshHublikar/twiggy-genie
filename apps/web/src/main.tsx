import { StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { loadCatalogue } from './catalogue'
import { BrandMark, CuisineMark, PlateIllustration } from './Illustrations'
import { Icon } from './Icons'
import { ProfilePage } from './ProfilePage'
import { CartPage } from './CartPage'
import { GeniePage } from './GeniePage'
import { demoRequest, demoTool, type AccountUser, type DemoState } from './demo'
import { readSavedProfile } from '../../../packages/shared/src/profile'
import { searchCommerce } from '../../../packages/shared/src/commerce'
import { dishRestriction, emptyCart, type Cart, type DemoOrder } from '../../../packages/shared/src/cart'
import type { Conversation } from '../../../packages/shared/src/chat'
import type { FoodProfile } from '../../../packages/shared/src/types'
import type { Catalogue, Restaurant } from './types'
import './styles.css'

function App() {
  const [profile, setProfile] = useState(() => {
    try { return readSavedProfile(localStorage.getItem('twiggy-food-profile')) }
    catch { return readSavedProfile(null) }
  })
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null)
  const [cart, setCart] = useState<Cart>(emptyCart)
  const [orders, setOrders] = useState<DemoOrder[]>([])
  const [conversation, setConversation] = useState<Conversation>({ messages: [] })
  const [provider, setProvider] = useState<'rules' | 'gemini'>('rules')
  const [user, setUser] = useState<AccountUser | null>(null)
  const [mcpUrl, setMcpUrl] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [city, setCity] = useState(profile.city)
  const [cuisine, setCuisine] = useState('All cuisines')
  const [query, setQuery] = useState('')
  const [maxPrice, setMaxPrice] = useState('')
  const [maxEta, setMaxEta] = useState('')
  const [vegOnly, setVegOnly] = useState(false)
  const [selected, setSelected] = useState<Restaurant | null>(null)
  const [page, setPage] = useState<'landing' | 'login' | 'signup' | 'catalogue' | 'profile' | 'cart' | 'genie' | 'log'>('landing')
  const [limit, setLimit] = useState(9)

  useEffect(() => {
    let active = true
    loadCatalogue().then((data) => { if (active) setCatalogue(data) })
      .catch(() => { if (active) setError('The catalogue could not be loaded. Please refresh to try again.') })
    return () => { active = false }
  }, [])

  async function refreshDemo() {
    const state = await demoRequest<DemoState>('state')
    setCart(state.cart)
    setOrders(state.orders)
    setConversation(state.conversation)
    setUser(state.user ?? null)
    setMcpUrl(state.mcpUrl)
    setProvider(state.provider)
    return state
  }

  async function refreshAfterAuth() {
    const state = await refreshDemo()
    setPage(state.user ? 'catalogue' : 'landing')
    let saved = readSavedProfile(null)
    try { saved = readSavedProfile(localStorage.getItem('twiggy-food-profile')) } catch { /* Browser storage may be unavailable. */ }
    setProfile({ ...state.profile, address: state.user ? state.profile.address : saved.address })
    setCity(state.profile.city)
  }

  useEffect(() => {
    let active = true
    demoRequest<DemoState>('state').then(async (state) => {
      if (!active) return
      let saved = readSavedProfile(null)
      try { saved = readSavedProfile(localStorage.getItem('twiggy-food-profile')) } catch { /* Browser storage may be unavailable. */ }
      if (!state.user && state.version === 0 && saved.address) {
        await demoRequest('profile', { ...saved, address: '' })
        state = await demoRequest<DemoState>('state')
      }
      if (!active) return
      setCart(state.cart); setOrders(state.orders); setConversation(state.conversation); setProvider(state.provider)
      setUser(state.user ?? null); setMcpUrl(state.mcpUrl)
      if (state.user) setPage((current) => current === 'landing' ? 'catalogue' : current)
      setProfile({ ...state.profile, address: state.user ? state.profile.address : saved.address })
      setCity(state.profile.city)
    }).catch(() => { if (active) setNotice('Demo storage is unavailable. Please restart the API.') })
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
  const matches = useMemo(() => catalogue ? searchCommerce(catalogue, {
    city, query, cuisine, maxPrice: maxPrice ? Number(maxPrice) : undefined,
    maxEta: maxEta ? Number(maxEta) : undefined, veg: vegOnly,
  }) : [], [catalogue, city, query, cuisine, maxPrice, maxEta, vegOnly])
  const menu = useMemo(() => catalogue?.dishes.filter((d) => d.restaurant_id === selected?.id) ?? [], [catalogue, selected])

  async function saveProfile(next: FoodProfile) {
    try {
      await demoRequest('profile', user ? next : { ...next, address: '' })
      if (!user) localStorage.setItem('twiggy-food-profile', JSON.stringify(next))
      setProfile(next)
      setCity(next.city)
      setLimit(9)
      return true
    } catch {
      return false
    }
  }

  async function changeQuantity(dishId: string, quantity: number) {
    try {
      await demoTool('add_to_cart', { dish_id: dishId, quantity, mode: 'set' })
      await refreshDemo()
      setNotice('')
      return true
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Unable to update cart.')
      return false
    }
  }

  async function addDish(dishId: string) {
    const quantity = cart.items.find((item) => item.dishId === dishId)?.quantity ?? 0
    if (await changeQuantity(dishId, quantity + 1)) setNotice('Added to your cart.')
  }

  async function placeDemoOrder(confirmationId: string, extra: boolean) {
    try {
      await demoTool('place_order', { confirmation_id: confirmationId, confirm_high_value: extra })
      await refreshDemo()
      setNotice('Demo order placed. See order history for its status.')
      return true
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Unable to place demo order.'); return false }
  }

  async function cancelOrder(id: string) {
    try {
      await demoTool('cancel_order', { order_id: id })
      await refreshDemo()
      setNotice('Demo order cancelled.')
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Unable to cancel order.') }
  }

  async function clearCart() {
    try { await demoRequest('clear', {}); await refreshDemo() }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Unable to clear cart.') }
  }

  return <>
    <header className="site-header">
      <div className="header-inner">
        <button className="brand" onClick={() => setPage(user ? 'catalogue' : 'landing')} aria-label="Twiggy Genie home">
          <span className="brand-mark"><BrandMark /></span>
          <span>Twiggy <strong>Genie</strong><small>FOOD DISCOVERY</small></span>
        </button>
        {user && page !== 'landing' ? <>
        <nav className="nav" aria-label="Main navigation">
          <button className={page === 'catalogue' ? 'active' : ''} onClick={() => setPage('catalogue')}><Icon name="grid" size={16}/> Catalogue</button>
          <button className={page === 'profile' ? 'active' : ''} onClick={() => setPage('profile')}><Icon name="user" size={16}/> {user ? user.name.split(' ')[0] : 'Profile'}</button>
          <button className={page === 'cart' ? 'active' : ''} onClick={() => setPage('cart')}><Icon name="bag" size={16}/> Cart ({cart.items.reduce((n, i) => n + i.quantity, 0)})</button>
          <button className={page === 'genie' ? 'active' : ''} onClick={() => setPage('genie')}>Genie</button>
          <button className={page === 'log' ? 'active' : ''} onClick={() => setPage('log')}><Icon name="book" size={16}/> Build log</button>
        </nav>
        <label className="city-select">
          <Icon name="pin" size={17}/>
          <span className="sr-only">Browse city</span>
          <select value={city} onChange={(e) => { setCity(e.target.value); setLimit(9); setPage('catalogue') }}>
            <option>All cities</option>
            {(cities.length ? cities : ['Bengaluru']).map((c) => <option key={c}>{c}</option>)}
          </select>
          <Icon name="chevron" size={15}/>
        </label>
        </> : <nav className="public-nav" aria-label="Account navigation">
          <button className="public-login" onClick={() => setPage('login')}>Log in</button>
          <button className="primary-button" onClick={() => setPage('signup')}>Sign up <Icon name="arrow" size={16}/></button>
        </nav>}
      </div>
    </header>
    <main className="shell">
      {notice && <div className="notice" role="status">{notice}<button className="text-button" onClick={() => setNotice('')}>Dismiss</button></div>}
      {page === 'landing' ? <Landing onSignup={() => setPage('signup')} onLogin={() => setPage('login')}/> :
        page === 'login' || page === 'signup' ? <div className="account-layout">
          <div className="account-story">
            <div className="eyebrow hero-label"><span className="label-line"/> TWIGGY GENIE</div>
            <h1>A good meal<br/><em>starts here.</em></h1>
            <p>Keep your food preferences, orders and Genie conversations together.</p>
            <button className="story-back" onClick={() => setPage('landing')}>← Back to home</button>
          </div>
          <ProfilePage key={page} accountOnly initialAuthMode={page === 'signup' ? 'signup' : 'login'}
            profile={profile} user={user} mcpUrl={mcpUrl} onSave={saveProfile} onAuthChange={refreshAfterAuth}/>
        </div> : page === 'catalogue' ? <>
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
          <div className="delivery-filters">
            <label>Max dish price
              <select value={maxPrice} onChange={(e) => { setMaxPrice(e.target.value); setLimit(9) }}>
                <option value="">Any price</option><option value="200">₹200</option><option value="300">₹300</option><option value="500">₹500</option>
              </select>
            </label>
            <label>Delivery ETA
              <select value={maxEta} onChange={(e) => { setMaxEta(e.target.value); setLimit(9) }}>
                <option value="">Any time</option><option value="30">Up to 30 min</option><option value="45">Up to 45 min</option><option value="60">Up to 60 min</option>
              </select>
            </label>
            <label className="veg-filter"><input type="checkbox" checked={vegOnly} onChange={(e) => { setVegOnly(e.target.checked); setLimit(9) }}/> Veg options</label>
          </div>
          {error ? <p role="alert" className="empty">{error}</p> : !catalogue ? <p className="empty">Loading catalogue…</p> :
            matches.length === 0 ? <div className="empty">No restaurants match these filters. <button className="text-button" onClick={() => { setQuery(''); setCuisine('All cuisines'); setCity('All cities'); setMaxPrice(''); setMaxEta(''); setVegOnly(false) }}>Clear filters</button></div> :
            <div className="restaurant-grid">
              {matches.slice(0, limit).map((r) => <button className="restaurant-card" key={r.id} onClick={() => setSelected(r)}>
                <div className="card-top"><CuisineMark cuisine={r.cuisine}/><span className="rating"><Icon name="star" size={14}/> {r.rating.toFixed(1)}</span></div>
                <h3>{r.name}</h3><p className="card-sub">{r.cuisine} <span>·</span> {r.city}</p>
                <div className="card-footer"><span className="open-status"><Icon name="clock" size={14}/> {r.eta_minutes} min</span>
                  <span className="menu-link">View menu <Icon name="arrow" size={15}/></span></div>
              </button>)}
            </div>}
          {matches.length > limit && <button className="load-more" onClick={() => setLimit((n) => n + 9)}>Show more restaurants <Icon name="arrow" size={16}/></button>}
        </section>
      </> : page === 'profile' ? <ProfilePage profile={profile} user={user} mcpUrl={mcpUrl} onSave={saveProfile} onAuthChange={refreshAfterAuth}/> :
        page === 'cart' ? catalogue ? <CartPage cart={cart} catalogue={catalogue} profile={profile} orders={orders}
          onQuantity={changeQuantity} onClear={clearCart} onPlace={placeDemoOrder} onCancel={cancelOrder}
          onProfile={() => setPage('profile')}/> :
          <p className="empty">{error || 'Loading catalogue…'}</p> :
        page === 'genie' ? <GeniePage conversation={conversation} cart={cart} catalogue={catalogue} profile={profile} provider={provider}
          onRefresh={refreshDemo} onCart={() => setPage('cart')}/> : <BuildLog/>}
    </main>
    <footer className="site-footer"><span>Twiggy Genie</span><span>Genie · Day 04</span></footer>
    {selected && <div className="overlay" onMouseDown={() => setSelected(null)}>
      <section className="menu-panel" role="dialog" aria-modal="true" aria-labelledby="menu-title" onMouseDown={(e) => e.stopPropagation()}>
        <div className="panel-top"><span className="eyebrow">RESTAURANT MENU</span>
          <button className="icon-button" autoFocus onClick={() => setSelected(null)} aria-label="Close menu"><Icon name="close"/></button></div>
        <CuisineMark cuisine={selected.cuisine}/>
        <h2 id="menu-title">{selected.name}</h2>
        <p className="panel-sub">{selected.cuisine} · {selected.city} · {selected.open_hours}</p>
        {notice && <div className="notice" role="status">{notice}</div>}
        <button className="text-button" onClick={() => { setSelected(null); setPage('cart'); setNotice('') }}>View cart ({cart.items.reduce((n, i) => n + i.quantity, 0)})</button>
        <div className="menu-list">{menu.map((d) => <article className="dish" key={d.id}>
          <div><h3>{d.name}</h3><p>{d.veg_type === 'nonveg' ? 'Non-veg' : d.veg_type === 'egg' ? 'Egg' : 'Veg'} · {d.prep_minutes} min prep · Spice {d.spice_level}/5</p>
            {dishRestriction(d, profile) && <p>{dishRestriction(d, profile)}</p>}</div>
          <div className="dish-actions"><strong>₹{d.price}</strong>
            <button className="add-button" disabled={!!dishRestriction(d, profile) || !selected.is_open} onClick={() => addDish(d.id)}>Add</button>
          </div>
        </article>)}</div>
      </section>
    </div>}
  </>
}

function Landing({ onSignup, onLogin }: { onSignup: () => void; onLogin: () => void }) {
  return <div className="landing-page">
    <section className="landing-hero">
      <div className="landing-copy">
        <div className="eyebrow hero-label"><span className="label-line"/> FOOD DISCOVERY · INDIA</div>
        <h1>Find your next<br/><em>good meal.</em></h1>
        <p>Explore local restaurant menus and let Genie help you find a meal that fits your taste, budget and preferences.</p>
        <div className="landing-actions">
          <button className="landing-primary" onClick={onSignup}>Get started <Icon name="arrow" size={17}/></button>
          <button className="landing-secondary" onClick={onLogin}>Log in</button>
        </div>
      </div>
      <div className="landing-art"><PlateIllustration/><span>FIG. 01 &nbsp; / &nbsp; THE RICE PLATE</span></div>
    </section>
    <section className="landing-features" aria-label="What you can do">
      {[
        ['01', 'Explore the catalogue', 'Browse restaurants and dishes across six Indian cities.'],
        ['02', 'Meet Genie', 'Describe your meal and get help finding a match.'],
        ['03', 'Review your order', 'Check your cart, total and estimated delivery before ordering.'],
      ].map(([number, title, description]) => <article key={number}>
        <span className="eyebrow">{number} /</span><h2>{title}</h2><p>{description}</p>
      </article>)}
    </section>
  </div>
}

function BuildLog() {
  const steps = [
    ['01', 'Setup and catalogue', 'Dataset imported, typed catalogue and restaurant menus available.', 'Complete'],
    ['02', 'Profiles and commerce foundation', 'Browser preferences, search, ETA and status simulation added. Account integration remains pending.', 'Foundation complete'],
    ['03', 'Commerce, local MCP and Genie', 'Persistent demo commerce, local tools, streaming conversation, live cart and initial evals.', 'Demo complete'],
    ['04', 'Accounts, remote MCP and Genie', 'Per-user accounts, persistent profiles, Streamable HTTP MCP with Bearer tokens, Gemini verification, and full eval audit.', 'Complete'],
    ['05', 'Verification and release', 'Hosting deployment, final smoke checks and submission links.', 'Ready'],
  ] as const
  return <section className="log-page">
    <div className="eyebrow section-label">PROJECT JOURNAL</div><h1>Build log</h1>
    <p className="log-intro">Daily milestones for Twiggy Genie.</p>
    <div className="log-list">{steps.map(([number, title, description, status]) => <article className="log-row" key={number}>
      <span className="log-number">{number}</span><div><h2>{title}</h2><p>{description}</p></div>
      <span className="log-status">{status}</span>
    </article>)}</div>
  </section>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
