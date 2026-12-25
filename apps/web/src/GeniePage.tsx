import { useEffect, useRef, useState } from 'react'
import type { ChatMessage, Conversation, ToolStep } from '../../../packages/shared/src/chat'
import { previewCart, type Cart } from '../../../packages/shared/src/cart'
import type { Catalogue, FoodProfile } from '../../../packages/shared/src/types'
import { Icon } from './Icons'

export function GeniePage({ conversation, cart, catalogue, profile, provider, onRefresh, onCart }: {
  conversation: Conversation; cart: Cart; catalogue: Catalogue | null; profile: FoodProfile
  onRefresh: () => Promise<unknown>; onCart: () => void
  provider: 'rules' | 'openai'
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(conversation.messages)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { setMessages(conversation.messages) }, [conversation])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [messages])
  let preview = null
  if (catalogue && cart.items.length) {
    try { preview = previewCart(cart, catalogue, profile) } catch { /* Cart needs review. */ }
  }

  async function send(text: string) {
    const message = text.trim()
    if (!message || busy) return
    setInput(''); setError(''); setBusy(true)
    const prior = [...messages, { role: 'user' as const, text: message }]
    setMessages([...prior, { role: 'genie', text: '', steps: [] }])
    let reply = ''
    const steps: ToolStep[] = []
    function update() { setMessages([...prior, { role: 'genie', text: reply, steps: [...steps] }]) }
    try {
      const response = await fetch('/api/demo/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }),
      })
      if (!response.ok || !response.body) {
        const result = await response.json()
        throw new Error(result.error ?? 'Genie could not respond.')
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const events = buffer.split('\n\n')
        buffer = events.pop() ?? ''
        for (const event of events) {
          if (!event.startsWith('data: ')) continue
          const data = JSON.parse(event.slice(6)) as { type: string; text?: string; step?: ToolStep }
          if (data.type === 'tool' && data.step) steps.push(data.step)
          if (data.type === 'delta') reply += data.text ?? ''
          if (data.type === 'error') throw new Error(data.text ?? 'Genie could not respond.')
          update()
        }
      }
      await onRefresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Genie could not respond.')
      await onRefresh().catch(() => {})
    } finally { setBusy(false) }
  }

  return <section className="genie-page">
    <div className="eyebrow section-label">FOOD ASSISTANT</div>
    <h1>Genie chat</h1>
    <p className="profile-intro">Explore the menu, edit your cart and confirm a demo order. {provider === 'openai' ? 'Model-backed mode' : 'Local rules mode'}</p>
    <div className="genie-layout">
      <div className="chat-box">
        <div className="chat-messages" aria-live="polite">
          {!messages.length && <div className="chat-welcome">
            <h2>What would you like to eat?</h2>
            <p>Try a food type and a budget. Genie uses your saved preferences.</p>
            {['Find dosa under ₹500', 'Show my cart', 'Track my last order'].map((example) =>
              <button key={example} className="suggestion" onClick={() => void send(example)}>{example}</button>)}
          </div>}
          {messages.map((message, index) => <article key={index} className={`chat-message ${message.role}`}>
            <span className="eyebrow">{message.role === 'user' ? 'YOU' : 'GENIE'}</span>
            <p>{message.text || 'Working…'}</p>
            {!!message.steps?.length && <details className="tool-trace">
              <summary>Tool activity · {message.steps.length} calls</summary>
              {message.steps.map((step, i) => <div key={i}><strong>{step.name}</strong><code>{step.detail}</code></div>)}
            </details>}
          </article>)}
          <div ref={end}/>
        </div>
        {error && <p className="form-errors" role="alert">{error}</p>}
        <form className="chat-compose" onSubmit={(e) => { e.preventDefault(); void send(input) }}>
          <label className="sr-only" htmlFor="genie-message">Message Genie</label>
          <input id="genie-message" value={input} maxLength={1000} onChange={(e) => setInput(e.target.value)} placeholder="Ask Genie about a meal…"/>
          <button className="primary-button" disabled={busy || !input.trim()} type="submit">Send <Icon name="arrow" size={16}/></button>
        </form>
      </div>
      <aside className="cart-box live-cart">
        <div className="eyebrow section-label">LIVE CART</div><h2>{preview?.restaurantName ?? 'Your cart'}</h2>
        {preview ? <>
          {preview.items.map((item) => <div className="summary-row" key={item.dishId}><span>{item.quantity} × {item.name}</span><span>₹{item.unitPrice * item.quantity}</span></div>)}
          <div className="summary-row summary-total"><strong>Total</strong><strong>₹{preview.total}</strong></div>
          <p className="panel-sub">{preview.deliveryCityMismatch ? 'Restaurant city estimate' : 'ETA'} · {preview.etaMinutes} min</p>
          {preview.deliveryCityMismatch && <p className="budget-warning">Update your delivery city before ordering.</p>}
        </> : <p className="panel-sub">{cart.items.length ? 'Review your cart to resolve its current preferences.' : 'No items yet.'}</p>}
        <button className="text-button" onClick={onCart}>Open cart <Icon name="arrow" size={15}/></button>
      </aside>
    </div>
  </section>
}
