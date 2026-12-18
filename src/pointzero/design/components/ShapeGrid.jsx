// src/pointzero/design/components/ShapeGrid.jsx — a drifting grid of shapes
// that lights up around the cursor, drawn on a canvas.
//
// Adapted from ShapeGrid by React Bits (reactbits.dev), JavaScript + CSS
// variant (user, 2026-12-18: the sign-in and landing background). Changes for
// PointZero: no colours of its own (every colour is passed in, read from the
// palette tokens by LandingGrid.jsx); flat only (the tilt, its perspective
// mist and the rainbow mode are left out, so there are no literal colours
// here); Tailwind classes instead of its stylesheet. Reduced motion holds the
// grid still and skips the intro.

import { useEffect, useRef } from 'react'

const SHAPES = ['square', 'tile', 'hexagon', 'triangle', 'diamond', 'circle', 'cross', 'dot']
const DIRECTIONS = {
  right: [1, 0],
  left: [-1, 0],
  up: [0, -1],
  down: [0, 1],
  diagonal: [Math.SQRT1_2, -Math.SQRT1_2],
  none: [0, 0],
}
const SQRT3 = Math.sqrt(3)
const OFFSET = 32768
const MAX_PIXELS = 8e6

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
const smoothstep = (edge0, edge1, value) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}
const smootherstep = (t) => t * t * t * (t * (t * 6 - 15) + 10)
const hash = (i, j) => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const keyOf = (i, j) => (i + OFFSET) * 65536 + (j + OFFSET)

/** The edge fade as a CSS mask: only its alpha counts, so black at a strength. */
const fadeMask = (amount) => {
  if (amount <= 0) return 'none'
  const edge = amount * 26
  const stops = []
  for (let k = 0; k <= 8; k++) {
    const t = k / 8
    stops.push(`color-mix(in srgb, black ${(smootherstep(t) * 100).toFixed(1)}%, transparent) ${(t * edge).toFixed(2)}%`)
  }
  const inner = stops.join(', ')
  const outer = [...stops].reverse().map((stop) => stop.replace(/ ([\d.]+)%$/, (_, value) => ` ${(100 - parseFloat(value)).toFixed(2)}%`)).join(', ')
  const axis = (direction) => `linear-gradient(${direction}, ${inner}, ${outer})`
  return `${axis('to right')}, ${axis('to bottom')}`
}

const layoutFor = (shape, size) => {
  if (shape === 'hexagon') {
    const radius = size / SQRT3
    return { stepX: radius * 1.5, stepY: size, radius }
  }
  if (shape === 'triangle') {
    const side = (size * 2) / SQRT3
    return { stepX: side / 2, stepY: size, side }
  }
  return { stepX: size, stepY: size }
}

const centerOf = (shape, layout, i, j) => {
  const { stepX, stepY } = layout
  if (shape === 'hexagon') return [i * stepX, j * stepY + (Math.abs(i) % 2 === 1 ? stepY / 2 : 0)]
  if (shape === 'triangle') {
    const up = (((i + j) % 2) + 2) % 2 === 0
    return [i * stepX, j * stepY + (up ? stepY * (2 / 3) : stepY / 3)]
  }
  if (shape === 'cross' || shape === 'dot') return [i * stepX, j * stepY]
  return [(i + 0.5) * stepX, (j + 0.5) * stepY]
}

const traceCell = (ctx, shape, layout, size, i, j, x, y, inset) => {
  if (shape === 'hexagon') {
    const r = layout.radius - inset
    for (let k = 0; k < 6; k++) {
      const angle = (Math.PI / 3) * k
      const px = x + r * Math.cos(angle)
      const py = y + r * Math.sin(angle)
      if (k === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
  } else if (shape === 'triangle') {
    const up = (((i + j) % 2) + 2) % 2 === 0
    const half = layout.side / 2 - inset * 1.7
    const height = size - inset * 2.6
    const top = up ? y - height * (2 / 3) : y + height * (2 / 3)
    const base = up ? y + height / 3 : y - height / 3
    ctx.moveTo(x, top)
    ctx.lineTo(x + half, base)
    ctx.lineTo(x - half, base)
    ctx.closePath()
  } else if (shape === 'diamond') {
    const r = size / 2 - inset
    ctx.moveTo(x, y - r)
    ctx.lineTo(x + r, y)
    ctx.lineTo(x, y + r)
    ctx.lineTo(x - r, y)
    ctx.closePath()
  } else if (shape === 'circle') {
    ctx.moveTo(x + size / 2 - inset, y)
    ctx.arc(x, y, Math.max(0.5, size / 2 - inset), 0, Math.PI * 2)
  } else if (shape === 'tile') {
    const half = size / 2 - Math.max(inset, size * 0.06)
    const r = Math.min(half, size * 0.22)
    ctx.roundRect(x - half, y - half, half * 2, half * 2, r)
  } else if (shape === 'cross') {
    const arm = size * 0.16 + inset
    ctx.moveTo(x - arm, y)
    ctx.lineTo(x + arm, y)
    ctx.moveTo(x, y - arm)
    ctx.lineTo(x, y + arm)
  } else if (shape === 'dot') {
    const r = size * 0.05 + inset
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, Math.PI * 2)
  } else {
    const half = size / 2 - inset
    ctx.rect(x - half, y - half, half * 2, half * 2)
  }
}

/**
 * lineColor, hoverColor (and hoverFillColor, accentColor) are required: CSS
 * colours from the palette. accentColor: the colour of cells that light on
 * their own (twinkle); hoverColor when not set.
 */
export default function ShapeGrid({
  shape = 'square',
  cellSize = 40,
  lineWidth = 1,
  direction = 'diagonal',
  speed = 0.5,
  lineColor,
  hoverColor,
  hoverFillColor,
  accentColor,
  fillOpacity = 0.15,
  radius = 1.5,
  trail = 0.6,
  glow = 0.35,
  twinkle = 0,
  fade = 1,
  clickCascade = true,
  intro = true,
  opacity = 1,
  paused = false,
  dpr,
  className = '',
  style,
}) {
  const containerRef = useRef(null)
  const canvasRef = useRef(null)
  const engineRef = useRef(null)
  const settingsRef = useRef(null)

  useEffect(() => {
    settingsRef.current = {
      shape: SHAPES.includes(shape) ? shape : 'square',
      cellSize: Math.max(8, cellSize),
      lineWidth: Math.max(0.25, lineWidth),
      direction: DIRECTIONS[direction] ? direction : 'diagonal',
      speed: Math.max(0, speed),
      lineColor,
      hoverColor,
      hoverFillColor: hoverFillColor ?? hoverColor,
      accentColor: accentColor ?? hoverColor,
      fillOpacity: clamp(fillOpacity, 0, 1),
      radius: Math.max(0, radius),
      trail: Math.max(0.05, trail),
      glow: clamp(glow, 0, 1),
      twinkle: clamp(twinkle, 0, 1),
      clickCascade,
      intro,
      paused,
      dpr,
    }
    engineRef.current?.redraw()
  })

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return undefined
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    const state = {
      alive: true, raf: 0, last: 0, time: 0, visible: true,
      width: 1, height: 1, ratio: 1, offsetX: 0, offsetY: 0,
      started: false, startedAt: 0,
      inside: false, pointerX: 0, pointerY: 0, spotX: 0, spotY: 0, spotVX: 0, spotVY: 0, spotPower: 0,
      lit: new Map(), accent: new Set(), cascades: [],
    }
    const settings = () => settingsRef.current

    const resize = () => {
      const s = settings()
      if (!s) return
      const width = Math.max(1, container.clientWidth)
      const height = Math.max(1, container.clientHeight)
      let ratio = s.dpr ?? Math.min(window.devicePixelRatio || 1, 2)
      const pixels = width * height * ratio * ratio
      if (pixels > MAX_PIXELS) ratio *= Math.sqrt(MAX_PIXELS / pixels)
      state.width = width
      state.height = height
      state.ratio = ratio
      const pw = Math.max(1, Math.round(width * ratio))
      const ph = Math.max(1, Math.round(height * ratio))
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph }
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
    }

    const range = (layout, margin) => {
      const { stepX, stepY } = layout
      return [
        Math.floor((state.offsetX - margin) / stepX) - 1,
        Math.ceil((state.offsetX + state.width + margin) / stepX) + 1,
        Math.floor((state.offsetY - margin) / stepY) - 1,
        Math.ceil((state.offsetY + state.height + margin) / stepY) + 1,
      ]
    }

    const nearestCell = (s, layout, wx, wy) => {
      const ci = Math.round(wx / layout.stepX)
      const cj = Math.round(wy / layout.stepY)
      let best = Infinity
      let cell = [ci, cj]
      for (let i = ci - 2; i <= ci + 2; i++) {
        for (let j = cj - 2; j <= cj + 2; j++) {
          const [x, y] = centerOf(s.shape, layout, i, j)
          const d = (x - wx) ** 2 + (y - wy) ** 2
          if (d < best) { best = d; cell = [i, j] }
        }
      }
      return cell
    }

    const illuminate = (s, layout, dt) => {
      const decay = Math.exp(-dt / s.trail)
      for (const [key, value] of state.lit) {
        const next = value * decay
        if (next < 0.004) state.lit.delete(key)
        else state.lit.set(key, next)
      }
      if (state.spotPower < 0.01) return
      const wx = state.spotX + state.offsetX
      const wy = state.spotY + state.offsetY
      const reach = Math.max(s.radius, 0.5) * s.cellSize
      const [hi, hj] = nearestCell(s, layout, wx, wy)
      const spanI = Math.ceil(reach / layout.stepX) + 2
      const spanJ = Math.ceil(reach / layout.stepY) + 2
      for (let i = hi - spanI; i <= hi + spanI; i++) {
        for (let j = hj - spanJ; j <= hj + spanJ; j++) {
          const [x, y] = centerOf(s.shape, layout, i, j)
          let value = s.radius > 0 ? smoothstep(reach, reach * 0.15, Math.hypot(x - wx, y - wy)) : 0
          if (i === hi && j === hj) value = Math.max(value, 1)
          value *= state.spotPower
          if (value <= 0.004) continue
          const key = keyOf(i, j)
          if (value > (state.lit.get(key) ?? 0)) state.lit.set(key, value)
        }
      }
    }

    const cascadeAt = (s, x, y) => {
      let value = 0
      for (const c of state.cascades) {
        const ring = Math.round(Math.hypot(x - c.x, y - c.y) / s.cellSize)
        const local = state.time - c.time - ring * 0.055
        if (local < 0) continue
        value = Math.max(value, Math.exp(-((local / 0.085) ** 2)) * c.power * Math.max(0, 1 - ring / c.reach))
      }
      return value
    }

    const draw = () => {
      const s = settings()
      if (!s?.lineColor || !s?.hoverColor) return
      const { ratio } = state
      const layout = layoutFor(s.shape, s.cellSize)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)

      const size = s.cellSize
      const [i0, i1, j0, j1] = range(layout, size)
      const markers = s.shape === 'cross' || s.shape === 'dot'
      const reach = Math.hypot(state.width, state.height) / 2
      const introRadius = s.intro && !reduce ? (state.time - state.startedAt) * reach * 1.8 : Infinity
      const originX = state.width / 2
      const originY = state.height / 2
      const centerX = originX + state.offsetX
      const centerY = originY + state.offsetY

      ctx.lineWidth = s.lineWidth
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.strokeStyle = s.lineColor
      ctx.fillStyle = s.lineColor
      ctx.beginPath()
      if (s.shape === 'square') {
        for (let i = i0; i <= i1; i++) {
          const x = i * layout.stepX - state.offsetX
          ctx.moveTo(x, -size)
          ctx.lineTo(x, state.height + size)
        }
        for (let j = j0; j <= j1; j++) {
          const y = j * layout.stepY - state.offsetY
          ctx.moveTo(-size, y)
          ctx.lineTo(state.width + size, y)
        }
      } else {
        for (let i = i0; i <= i1; i++) {
          for (let j = j0; j <= j1; j++) {
            const [cx, cy] = centerOf(s.shape, layout, i, j)
            traceCell(ctx, s.shape, layout, size, i, j, cx - state.offsetX, cy - state.offsetY, 0)
          }
        }
      }
      if (s.shape === 'dot') ctx.fill()
      else ctx.stroke()

      // The intro: the grid drawn in from the middle (only the alpha of these stops counts).
      if (introRadius !== Infinity) {
        const g = ctx.createRadialGradient(originX, originY, 0, originX, originY, Math.max(1, introRadius))
        g.addColorStop(0, 'black')
        g.addColorStop(0.82, 'black')
        g.addColorStop(1, 'transparent')
        ctx.globalCompositeOperation = 'destination-in'
        ctx.fillStyle = g
        ctx.fillRect(0, 0, state.width, state.height)
        ctx.globalCompositeOperation = 'source-over'
      }

      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const [cx, cy] = centerOf(s.shape, layout, i, j)
          let value = state.lit.get(keyOf(i, j)) ?? 0
          let accent = false
          if (state.cascades.length) value = Math.max(value, cascadeAt(s, cx, cy))
          if (s.twinkle > 0 && !reduce) {
            const seed = hash(i, j)
            const wave = Math.sin(state.time * (0.35 + seed * 0.5) + seed * 40)
            const sparkle = s.twinkle * 0.7 * Math.max(0, wave) ** 18
            if (sparkle > value) { value = sparkle; accent = true }
          }
          if (introRadius !== Infinity) {
            const front = introRadius - Math.hypot(cx - centerX, cy - centerY)
            if (front < 0) continue
            value = Math.max(value, Math.exp(-((front / (size * 1.4)) ** 2)) * 0.85)
          }
          if (value <= 0.01) continue
          const color = accent ? s.accentColor : s.hoverColor
          const x = cx - state.offsetX
          const y = cy - state.offsetY
          ctx.beginPath()
          traceCell(ctx, s.shape, layout, size, i, j, x, y, markers ? value * size * 0.08 : s.lineWidth * 0.5)
          if (markers) {
            ctx.globalAlpha = Math.min(1, value)
            if (s.glow > 0) { ctx.shadowColor = color; ctx.shadowBlur = s.glow * 14 * value }
            if (s.shape === 'dot') { ctx.fillStyle = color; ctx.fill() } else { ctx.strokeStyle = color; ctx.lineWidth = s.lineWidth * (1 + value * 0.6); ctx.stroke() }
            ctx.shadowBlur = 0
            continue
          }
          if (s.fillOpacity > 0) {
            ctx.globalAlpha = Math.min(1, value) * s.fillOpacity
            ctx.fillStyle = accent ? s.accentColor : s.hoverFillColor
            ctx.fill()
          }
          ctx.globalAlpha = Math.min(1, value) * 0.85
          if (s.glow > 0) { ctx.shadowColor = color; ctx.shadowBlur = s.glow * 16 * value }
          ctx.strokeStyle = color
          ctx.lineWidth = s.lineWidth
          ctx.stroke()
          ctx.shadowBlur = 0
        }
      }
      ctx.globalAlpha = 1
    }

    const frame = (now) => {
      state.raf = 0
      if (!state.alive) return
      const s = settings()
      if (!s) return
      const dt = state.last ? Math.min(0.05, (now - state.last) / 1000) : 1 / 60
      state.last = now
      resize()
      if (!state.started) { state.started = true; state.startedAt = state.time }
      if (!s.paused) {
        state.time += dt
        if (!reduce) {
          const [dx, dy] = DIRECTIONS[s.direction]
          state.offsetX -= dx * s.speed * 60 * dt
          state.offsetY -= dy * s.speed * 60 * dt
        }
        const want = state.inside ? 1 : 0
        state.spotPower += (want - state.spotPower) * (1 - Math.exp(-(want ? 10 : 5) * dt))
        const stiffness = 220
        const damping = 2 * Math.sqrt(stiffness) * 0.85
        state.spotVX += (stiffness * (state.pointerX - state.spotX) - damping * state.spotVX) * dt
        state.spotVY += (stiffness * (state.pointerY - state.spotY) - damping * state.spotVY) * dt
        state.spotX += state.spotVX * dt
        state.spotY += state.spotVY * dt
        illuminate(s, layoutFor(s.shape, s.cellSize), dt)
        state.cascades = state.cascades.filter((c) => state.time - c.time < c.reach * 0.055 + 0.4)
      }
      draw()
      const still = s.speed === 0 || s.direction === 'none' || reduce
      const settled = s.paused || (still && state.lit.size === 0 && state.cascades.length === 0 && s.twinkle === 0 && state.spotPower < 0.005 && state.time - state.startedAt > 3)
      if (!settled && state.visible) state.raf = requestAnimationFrame(frame)
      else state.last = 0
    }

    const wake = () => { if (!state.raf && state.alive && state.visible) state.raf = requestAnimationFrame(frame) }

    const pointFrom = (event) => {
      const rect = container.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null
      return [x, y]
    }
    const onMove = (event) => {
      const point = pointFrom(event)
      if (point && !state.inside && state.spotPower < 0.02) {
        state.spotX = point[0]; state.spotY = point[1]; state.spotVX = 0; state.spotVY = 0
      }
      state.inside = point !== null
      if (point) { state.pointerX = point[0]; state.pointerY = point[1]; wake() }
    }
    const onLeave = () => { state.inside = false }
    const onDown = (event) => {
      const s = settings()
      if (!s?.clickCascade) return
      const point = pointFrom(event)
      if (!point) return
      state.cascades.push({ x: point[0] + state.offsetX, y: point[1] + state.offsetY, time: state.time, power: 1, reach: Math.hypot(state.width, state.height) / s.cellSize })
      if (state.cascades.length > 6) state.cascades.shift()
      wake()
    }

    const resizeObserver = new ResizeObserver(() => { resize(); draw(); wake() })
    resizeObserver.observe(container)
    const visibility = new IntersectionObserver((entries) => {
      state.visible = entries.some((e) => e.isIntersecting)
      if (state.visible) wake()
    })
    visibility.observe(container)
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerdown', onDown, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    window.addEventListener('blur', onLeave)
    engineRef.current = { redraw: () => { resize(); draw(); wake() } }
    resize()
    wake()

    return () => {
      state.alive = false
      cancelAnimationFrame(state.raf)
      resizeObserver.disconnect()
      visibility.disconnect()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onDown)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('blur', onLeave)
      engineRef.current = null
    }
  }, [])

  const mask = fadeMask(clamp(fade, 0, 1))
  return (
    <div ref={containerRef} className={`relative h-full w-full overflow-hidden ${className}`.trim()}
      style={{ opacity: clamp(opacity, 0, 1), ...(mask === 'none' ? null : { maskImage: mask, WebkitMaskImage: mask, maskComposite: 'intersect', WebkitMaskComposite: 'source-in' }), ...style }}>
      <canvas ref={canvasRef} className="absolute left-0 top-0 block" />
    </div>
  )
}
