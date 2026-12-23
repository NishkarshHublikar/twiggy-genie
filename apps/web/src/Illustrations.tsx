import type { CSSProperties } from 'react'

export function BrandMark() {
  return <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <path d="M6 20h28c-1.6 8-6.7 12-14 12S7.6 28 6 20Z" fill="currentColor"/>
    <path d="M13 35h14M12 15c0-3 4-3 4-6m4 6c0-4 4-5 4-9m2 9c0-3 4-3 4-6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/>
  </svg>
}

export function PlateIllustration() {
  const grains = Array.from({ length: 150 }, (_, i) => {
    const angle = i * 2.39996
    const radius = 58 * Math.sqrt((i + 1) / 150)
    const x = 150 + Math.cos(angle) * radius * 0.91
    const y = 143 + Math.sin(angle) * radius * 0.77
    return <ellipse key={i} cx={x} cy={y} rx="3.8" ry="1.35" transform={`rotate(${(i * 47) % 180} ${x} ${y})`} />
  })
  return <svg className="plate-art" viewBox="0 0 300 300" role="img" aria-label="Illustration of a plate of rice and herbs">
    <defs>
      <pattern id="rim" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <path d="M0 0v5" stroke="#d6c88e" strokeWidth="1" opacity=".6"/>
      </pattern>
    </defs>
    <g fill="none" stroke="#e6d9a8">
      <circle cx="150" cy="150" r="139" strokeWidth="1.4"/>
      <circle cx="150" cy="150" r="135" strokeWidth=".8"/>
      <circle cx="150" cy="150" r="130" fill="url(#rim)" strokeWidth="1.3"/>
      <circle cx="150" cy="150" r="113" fill="#264e3c" strokeWidth="1.4"/>
      <circle cx="150" cy="150" r="108" strokeWidth=".8"/>
      {Array.from({ length: 72 }, (_, i) => <path key={i} d="M150 21v8" transform={`rotate(${i * 5} 150 150)`} strokeWidth="1"/>)}
    </g>
    <path d="M88 141c4-33 33-55 67-51 37 4 63 31 57 63-5 32-31 54-65 53-35-1-66-29-59-65Z" fill="#a49a5c" stroke="#e6d9a8" strokeWidth="1.5"/>
    <g fill="#f1df9b" opacity=".95">{grains}</g>
    {[ [112,110,-35], [186,111,35], [196,164,65], [124,183,-20], [153,104,15] ].map(([x,y,r],i) =>
      <g key={i} transform={`translate(${x} ${y}) rotate(${r})`} fill="#365b3a" stroke="#e6d9a8" strokeWidth="1">
        <path d="M0 13Q-19 1-9-10Q0-13 0 7Q3-12 13-10Q21 0 0 13Z"/>
        <path d="M0 15V-4M0 7l-8-12M0 7L10-5" fill="none"/>
      </g>
    )}
    <g fill="#ba7147" stroke="#e6d9a8" strokeWidth="1.2">
      <path d="M95 155q15-12 27-6-11 11-24 12Z"/>
      <path d="M161 181q14-13 28-11-9 13-25 17Z"/>
      <path d="M165 121q8-12 19-14-2 13-15 20Z"/>
    </g>
  </svg>
}

export function CuisineMark({ cuisine }: { cuisine: string }) {
  const tone = ['#e9d9bf', '#dfe4d3', '#ead7c9', '#e1dfc9'][Array.from(cuisine).reduce((n, c) => n + c.charCodeAt(0), 0) % 4]
  const kind = cuisine.toLowerCase()
  return <span className="cuisine-mark" style={{ '--tone': tone } as CSSProperties}>
    <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {kind.includes('biryani') ? <>
        <path d="M11 33h42c-2 13-10 19-21 19S13 46 11 33Z M15 31q4-10 17-10t17 10 M22 55h20"/>
        <path d="M23 27l4 2m5-5 3 3m5 0 3 2M17 37q15 8 30 0"/>
      </> : kind.includes('chinese') ? <>
        <path d="M13 31h38c-2 12-8 19-19 19S15 43 13 31Zm9 23h20M37 29 48 10M42 30 54 12"/>
        <path d="M19 30q-3-9 4-8t4 8m4 0q-3-11 4-10t3 8"/>
      </> : <>
        <ellipse cx="32" cy="37" rx="22" ry="13"/>
        <path d="M10 37q6 16 22 16t22-16M17 34q5-11 15-12t16 12q-16 9-31 0Z"/>
        <path d="M24 30l5 4m2-7 5 5m2-5 5 5M22 42q10 5 20 0"/>
      </>}
    </svg>
  </span>
}
