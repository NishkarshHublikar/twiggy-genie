import { useEffect, useState } from 'react'
import { demoOrderStatus, previewCart, type Cart, type CartPreview, type DemoOrder } from '../../../packages/shared/src/cart'
import type { Catalogue, FoodProfile } from '../../../packages/shared/src/types'
import { Icon } from './Icons'
import { demoTool } from './demo'

export function CartPage({ cart, catalogue, profile, orders, onQuantity, onClear, onPlace, onCancel, onProfile }: {
  cart: Cart; catalogue: Catalogue; profile: FoodProfile; orders: DemoOrder[]
  onQuantity: (dishId: string, quantity: number) => void
  onClear: () => void
  onPlace: (confirmationId: string, extra: boolean) => Promise<boolean>
  onCancel: (id: string) => void
  onProfile: () => void
}) {
  const [tab, setTab] = useState<'cart' | 'orders'>('cart')
  const [reviewing, setReviewing] = useState(false)
  const [confirmationId, setConfirmationId] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [reviewLoading, setReviewLoading] = useState(false)
  const [extra, setExtra] = useState(false)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  let preview: CartPreview | null = null
  let error = ''
  if (cart.items.length) {
    try { preview = previewCart(cart, catalogue, profile) }
    catch (e) { error = e instanceof Error ? e.message : 'Unable to review cart.' }
  }
  function change(dishId: string, quantity: number) {
    setReviewing(false)
    setExtra(false)
    onQuantity(dishId, quantity)
  }
  async function review() {
    setReviewLoading(true)
    setReviewError('')
    try {
      const result = await demoTool<{ confirmation_id: string }>('preview_order')
      setConfirmationId(result.confirmation_id)
      setReviewing(true)
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : 'Unable to review cart.')
    } finally { setReviewLoading(false) }
  }
  return <section className="cart-page">
    <div className="eyebrow section-label">ORDERING</div>
    <h1>Your cart</h1>
    <p className="profile-intro">Review your items and follow orders in the shared local demo.</p>
    <div className="cart-tabs">
      <button className={tab === 'cart' ? 'active' : ''} onClick={() => setTab('cart')}>Cart ({cart.items.reduce((n, i) => n + i.quantity, 0)})</button>
      <button className={tab === 'orders' ? 'active' : ''} onClick={() => setTab('orders')}>Order history ({orders.length})</button>
    </div>
    {tab === 'cart' ? <>
      {!cart.items.length && <div className="empty">Your cart is empty. Choose a dish from the catalogue to get started.</div>}
      {error && <div className="form-errors" role="alert">{error} <button className="text-button" onClick={onClear}>Clear cart</button></div>}
      {preview && <div className="cart-layout">
        <section className="cart-box">
          <div className="cart-box-heading"><h2>{preview.restaurantName}</h2><button className="text-button" onClick={() => { setReviewing(false); onClear() }}>Clear cart</button></div>
          {preview.items.map((item) => <article className="cart-item" key={item.dishId}>
            <div><h3>{item.name}</h3><p>₹{item.unitPrice} each</p></div>
            <div className="quantity-control">
              <button aria-label={`Remove one ${item.name}`} onClick={() => change(item.dishId, item.quantity - 1)}>−</button>
              <span>{item.quantity}</span>
              <button aria-label={`Add one ${item.name}`} onClick={() => change(item.dishId, item.quantity + 1)}>+</button>
            </div>
            <strong>₹{item.unitPrice * item.quantity}</strong>
          </article>)}
        </section>
        <aside className="cart-box">
          <h2>Order summary</h2>
          <div className="summary-row"><span>Subtotal</span><span>₹{preview.subtotal}</span></div>
          <div className="summary-row"><span>Delivery fee</span><span>₹{preview.deliveryFee}</span></div>
          <div className="summary-row"><span>Platform fee</span><span>₹{preview.platformFee}</span></div>
          <div className="summary-row summary-total"><strong>Total</strong><strong>₹{preview.total}</strong></div>
          <p className="panel-sub">{preview.deliveryCityMismatch ? 'Restaurant city estimate' : 'Estimated delivery'} · {preview.etaMinutes} min</p>
          {preview.deliveryCityMismatch && <div className="budget-warning" role="alert">
            Your delivery city is {profile.city}, but this restaurant is in {catalogue.restaurants.find((r) => r.id === preview.restaurantId)?.city}.
            {' '}<button className="text-button" onClick={onProfile}>Update delivery profile</button>
          </div>}
          {preview.exceedsBudget && <p className="budget-warning">This total exceeds your default budget of ₹{profile.budget}.</p>}
          {reviewError && <p className="form-errors" role="alert">{reviewError}</p>}
          {!reviewing ? <button className="primary-button" disabled={reviewLoading || preview.deliveryCityMismatch} onClick={review}>{reviewLoading ? 'Reviewing…' : 'Review order'} <Icon name="arrow" size={16}/></button> :
            <div className="review-area">
              <p>Confirm this simulated order for ₹{preview.total}.</p>
              {preview.needsExtraConfirmation && <label><input type="checkbox" checked={extra} onChange={(e) => setExtra(e.target.checked)}/> I confirm the total is above ₹2,000.</label>}
              <button className="primary-button" disabled={preview.needsExtraConfirmation && !extra} onClick={async () => {
                if (await onPlace(confirmationId, extra)) {
                  setReviewing(false); setExtra(false); setTab('orders'); setNow(Date.now())
                } else { setReviewing(false); setExtra(false); setReviewError('Please review your cart again.') }
              }}>Place demo order</button>
            </div>}
        </aside>
      </div>}
    </> : <div className="order-history">
      {!orders.length && <div className="empty">No demo orders yet.</div>}
      {orders.map((order) => {
        const status = demoOrderStatus(order, now)
        return <article className="cart-box" key={order.id}>
          <div className="cart-box-heading"><h2>{order.restaurantName}</h2><span className="order-status">{status.replaceAll('_', ' ')}</span></div>
          <p className="panel-sub">{order.id} · ₹{order.total} · {order.etaMinutes} min ETA</p>
          <p className="panel-sub">{order.items.map((item) => `${item.quantity} × ${item.name}`).join(' · ')}</p>
          {(status === 'PLACED' || status === 'ACCEPTED') && <button className="text-button" onClick={() => onCancel(order.id)}>Cancel demo order</button>}
        </article>
      })}
    </div>}
  </section>
}
