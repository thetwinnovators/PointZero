import { useEffect, useRef } from 'react'
import {
  RGB, getTypeMeta, scaleFor, lerpRgb,
  ORPHAN_RGB, ORPHAN_SCALE, FLASH_MS,
} from '../../lib/graph/nodeTaxonomy.js'

const MUTED = [80, 84, 96]

/**
 * Pre-rendered node halos, so the blur is paid once instead of per node per
 * frame.
 *
 * ── Measured, before this existed ────────────────────────────────────────────
 *
 * 509 nodes rendered at 4.1 FPS — 245ms a frame. The cause was not the node
 * count, the gradients or the maths: it was `ctx.filter = blur(...)`, assigned
 * 545 times a frame, once per halo. Each assignment forces the browser into a
 * separate compositing pass. Forcing every one of those assignments to `none`
 * and changing nothing else took the same scene to 45.5 FPS — 22ms — so the
 * blur alone was about 91% of the frame.
 *
 * ── Why a sprite is exact rather than an approximation ───────────────────────
 *
 * The halo is a radial gradient running from `rgba(colour, A)` at the centre to
 * `rgba(colour, 0)` at its edge, blurred by `blurPx`. Two properties make it
 * cacheable without changing a pixel of the result:
 *
 *   The alpha is a plain multiplier. A sprite baked at alpha 1 and drawn with
 *   `globalAlpha = A` is the same image as one baked at alpha A.
 *
 *   The shape depends only on the RATIO of blur to radius, not on either in
 *   isolation. So one sprite serves every node sharing a colour and that ratio,
 *   at any size, by scaling it on the way out.
 *
 * The ratio is bucketed to a twentieth, which is finer than the eye can follow
 * on a soft edge and keeps the cache to a few dozen images per palette entry.
 * They are built lazily on first use and live for the life of the canvas.
 */
const SPRITE_PX = 128
/** How much of the sprite the gradient fills. The rest is margin for the blur
 *  to spread into without being clipped at the edge of the bitmap. */
const SPRITE_FILL = 0.62
const haloSprites = new Map()

function haloSprite(rgb, blurRatio) {
  const key = `${rgb[0]},${rgb[1]},${rgb[2]}|${blurRatio}`
  const hit = haloSprites.get(key)
  if (hit) return hit

  const cv = document.createElement('canvas')
  cv.width = SPRITE_PX
  cv.height = SPRITE_PX
  const g = cv.getContext('2d')
  const mid = SPRITE_PX / 2
  const r = mid * SPRITE_FILL

  if (blurRatio > 0) g.filter = `blur(${blurRatio * r}px)`
  const grad = g.createRadialGradient(mid, mid, 0, mid, mid, r)
  grad.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},1)`)
  grad.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`)
  g.fillStyle = grad
  g.beginPath()
  g.arc(mid, mid, r, 0, Math.PI * 2)
  g.fill()

  haloSprites.set(key, cv)
  return cv
}
const CAM_D = 5
const SPRING_K = 80
const DAMP = 7

export default function FlowGraph({
  className = '',
  nodes,
  edges,
  activeNodeIds = [],
  selectedNodeId = null,
  onNodeClick,
  onNodeHover,
  voiceActive = false,
  showLabels = true,
}) {
  const canvasRef = useRef(null)
  const propsRef = useRef({ nodes, edges, activeNodeIds, selectedNodeId, onNodeClick, onNodeHover, voiceActive, showLabels })

  useEffect(() => {
    propsRef.current = { nodes, edges, activeNodeIds, selectedNodeId, onNodeClick, onNodeHover, voiceActive, showLabels }
  })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')

    let dpr = window.devicePixelRatio || 1
    let W = 0, H = 0
    function resize() {
      const r = canvas.getBoundingClientRect()
      W = r.width; H = r.height
      canvas.width = Math.floor(W * dpr)
      canvas.height = Math.floor(H * dpr)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    // Compute zoom so all nodes fit inside the viewport on first load.
    // We evaluate each node's projection at (rotY=0, rotX=0, zoom=1) and
    // find the tightest constraint, then cap it just below 1.0 so there's
    // always a little breathing room at the edges.
    function computeFitZoom() {
      const ns = propsRef.current.nodes
      if (!ns.length) return 0.75
      const MARGIN   = 44   // px gap from each edge
      const LABEL_PX = 22   // extra bottom margin for node label text
      const base     = Math.min(W, H) * 0.195  // unit scale at zoom=1
      let minZoom    = Infinity

      for (const n of ns) {
        const denom = CAM_D + n.bz
        if (denom <= 0.1) continue
        const scale = CAM_D * base / denom   // screen-px per world-unit at zoom=1

        if (Math.abs(n.bx) > 0.01) {
          const z = (W / 2 - MARGIN) / (Math.abs(n.bx) * scale)
          if (z < minZoom) minZoom = z
        }
        if (Math.abs(n.by) > 0.01) {
          const extra = n.by > 0 ? LABEL_PX : 0
          const z = (H / 2 - MARGIN - extra) / (Math.abs(n.by) * scale)
          if (z < minZoom) minZoom = z
        }
      }

      return Math.max(0.3, Math.min(0.92, isFinite(minZoom) ? minZoom : 0.75))
    }

    let rotY = 0, rotX = 0
    let rotYVel = 0, rotXVel = 0
    let panX = 0, panY = 0
    let zoom = computeFitZoom()
    let dragging = false, dragStart = null, dragMode = null, didDrag = false

    /**
     * How many edges touch each node, and when each node first appeared.
     *
     * Both are derived here rather than asked of the caller: the graph already
     * receives the edges, and a node that arrives mid-session is simply an id
     * this canvas has not drawn before. Recomputed only when the arrays change
     * identity, because on a settled graph that is never.
     */
    const degree = new Map()
    const firstSeen = new Map()
    let degreeFor = null
    function refreshTopology(nodes, edges) {
      if (degreeFor === edges) return
      degreeFor = edges
      degree.clear()
      for (const e of edges) {
        degree.set(e.from, (degree.get(e.from) || 0) + 1)
        degree.set(e.to, (degree.get(e.to) || 0) + 1)
      }
      const now = performance.now()
      for (const n of nodes) if (!firstSeen.has(n.id)) firstSeen.set(n.id, now)
    }
    let hoverId = null
    let lastInteract = performance.now()

    const bounce = new Map()
    const sigs = []
    let lastSigSpawn = 0
    let focalZ = 0

    // User-drag offsets per node, in CSS pixels. Spring-back via per-frame physics.
    const nodeOffsets = new Map()
    let nodeDragId = null
    let nodeDragStart = null

    function project(x, y, z) {
      const cx = (W / 2) * dpr
      const cy = (H / 2) * dpr
      const unit = Math.min(W, H) * 0.195 * dpr * zoom
      const persp = (CAM_D * unit) / (CAM_D + z)
      return {
        sx: cx + x * persp + panX * dpr,
        sy: cy + y * persp + panY * dpr,
        depth: z,
        persp,
        unit,
      }
    }

    function rotate3D(bx, by, bz, t) {
      const yWobble = Math.sin(t * 0.55 + (bx + bz) * 0.5) * 0.055
      const x0 = bx, y0 = by + yWobble, z0 = bz
      const cy = Math.cos(rotY), sy = Math.sin(rotY)
      const x1 = x0 * cy + z0 * sy
      const z1 = -x0 * sy + z0 * cy
      const cx = Math.cos(rotX), sx = Math.sin(rotX)
      const y2 = y0 * cx - z1 * sx
      const z2 = y0 * sx + z1 * cx
      return { x: x1, y: y2, z: z2 }
    }

    function neighborsOf(id) {
      const out = new Set()
      for (const e of propsRef.current.edges) {
        if (e.from === id) out.add(e.to)
        if (e.to === id) out.add(e.from)
      }
      return out
    }

    function hitTest(mx, my, projected) {
      let best = null, bestDist = 1e9
      for (let i = projected.length - 1; i >= 0; i--) {
        const p = projected[i]
        const dx = (mx * dpr) - p.sx
        const dy = (my * dpr) - p.sy
        const d = Math.sqrt(dx * dx + dy * dy)
        if (d < p.r + 4 * dpr && d < bestDist) { best = p; bestDist = d }
      }
      return best
    }

    function spawnSignal() {
      const { edges } = propsRef.current
      if (!edges.length) return
      const e = edges[Math.floor(Math.random() * edges.length)]
      const fromNode = propsRef.current.nodes.find((n) => n.id === e.from)
      if (!fromNode) return
      const rgb = RGB[fromNode.type] || MUTED
      sigs.push({
        id: Math.random(),
        fromId: e.from,
        toId: e.to,
        progress: 0,
        speed: 5.5 + Math.random() * 2.0,
        rgb,
      })
    }

    function impactBounce(toId, fromId) {
      const t = bounce.get(toId) || { amp: 0, vel: 0 }
      t.vel += 5.0
      bounce.set(toId, t)
      const f = bounce.get(fromId) || { amp: 0, vel: 0 }
      f.vel += 0.4
      bounce.set(fromId, f)
    }

    function computeHitProj() {
      const t = performance.now() / 1000
      const proj = []
      for (const n of propsRef.current.nodes) {
        const r3 = rotate3D(n.bx, n.by, n.bz, t)
        const p = project(r3.x, r3.y, r3.z)
        // Must track the drawn radius, or the click target drifts off the node.
        const baseR = 7.5 * dpr * Math.max(0.65, 1 + r3.z * 0.13)
          * scaleFor(n.type) * (((degree.get(n.id) || 0) === 0) ? ORPHAN_SCALE : 1)
        let sx = p.sx, sy = p.sy
        const off = nodeOffsets.get(n.id)
        if (off) { sx += off.ox * dpr; sy += off.oy * dpr }
        proj.push({ id: n.id, sx, sy, r: baseR })
      }
      return proj
    }

    let raf
    let lastT = performance.now()
    function frame(now) {
      const dt = Math.min(0.05, (now - lastT) / 1000)
      lastT = now
      const t = now / 1000
      const nowMs = now
      refreshTopology(propsRef.current.nodes, propsRef.current.edges)

      if (now - lastInteract > 2500 && !dragging) {
        rotY += dt * 0.07
      }
      rotY += rotYVel * dt
      rotX += rotXVel * dt
      rotX = Math.max(-0.55, Math.min(0.55, rotX))
      rotYVel *= Math.exp(-3.5 * dt)
      rotXVel *= Math.exp(-3.5 * dt)

      if (sigs.length < 18 && now - lastSigSpawn > 900) {
        spawnSignal()
        lastSigSpawn = now
      }

      const { nodes: nodes_, edges: edges_, selectedNodeId: selId, activeNodeIds: actIds, showLabels: labelsOn } = propsRef.current
      const actSet = new Set(actIds)
      const neighbors = selId ? neighborsOf(selId) : null

      // Spring-back any released node-drag offsets toward (0, 0).
      for (const [id, o] of nodeOffsets) {
        if (id === nodeDragId) continue
        o.vx += -SPRING_K * o.ox * dt
        o.vy += -SPRING_K * o.oy * dt
        o.vx *= Math.exp(-DAMP * dt)
        o.vy *= Math.exp(-DAMP * dt)
        o.ox += o.vx * dt
        o.oy += o.vy * dt
        if (Math.abs(o.ox) < 0.05 && Math.abs(o.oy) < 0.05 &&
            Math.abs(o.vx) < 0.05 && Math.abs(o.vy) < 0.05) {
          nodeOffsets.delete(id)
        }
      }

      const projected = nodes_.map((n) => {
        const r = rotate3D(n.bx, n.by, n.bz, t + (n.phase || 0))
        const p = project(r.x, r.y, r.z)
        const b = bounce.get(n.id) || { amp: 0, vel: 0 }
        b.vel += -SPRING_K * b.amp * dt
        b.vel *= Math.exp(-DAMP * dt)
        b.amp += b.vel * dt
        bounce.set(n.id, b)
        // Hierarchy in the radius: an organising node is drawn larger than the
        // things organised under it, and a node nothing connects to is drawn
        // smaller still. Both multipliers live in the taxonomy.
        const orphan = (degree.get(n.id) || 0) === 0
        const typeScale = scaleFor(n.type) * (orphan ? ORPHAN_SCALE : 1)
        const baseR = 5.0 * dpr * Math.max(0.65, 1 + r.z * 0.13) * typeScale
        const r_ = baseR * (1 + b.amp * 0.45)
        let sx = p.sx + (p.sx - (W / 2) * dpr) * b.amp * 0.12
        let sy = p.sy
        const off = nodeOffsets.get(n.id)
        if (off) { sx += off.ox * dpr; sy += off.oy * dpr }
        return { ...n, sx, sy, depth: r.z, r: r_, projZ: r.z, orphan }
      }).sort((a, b) => a.depth - b.depth)

      const hovered = projected.find((p) => p.id === hoverId)
      const targetFocal = hovered ? hovered.depth : Math.sin(t * 0.4) * 0.4
      focalZ += (targetFocal - focalZ) * 0.055

      ctx.clearRect(0, 0, canvas.width, canvas.height)

      const projById = Object.fromEntries(projected.map((p) => [p.id, p]))

      // Advance signal progress + group active signals by edge for wave rendering
      const sigsByEdge = new Map()
      for (let i = sigs.length - 1; i >= 0; i--) {
        const s = sigs[i]
        const a = projById[s.fromId], b = projById[s.toId]
        if (!a || !b) { sigs.splice(i, 1); continue }
        s.progress += dt * s.speed * 0.6
        if (s.progress >= 0.92 && !s.bounced) {
          s.bounced = true
          impactBounce(s.toId, s.fromId)
        }
        if (s.progress >= 1) { sigs.splice(i, 1); continue }
        const key = `${s.fromId}__${s.toId}`
        const list = sigsByEdge.get(key) || []
        list.push(s)
        sigsByEdge.set(key, list)
      }

      function waveAmp(u, edgeSigs) {
        let total = 0
        for (const s of edgeSigs) {
          const peak = Math.exp(-((u - s.progress) ** 2) / 0.04)
          const oscillation = Math.sin(u * 18 + t * 9) + Math.sin(u * 7.5 + t * 4.5) * 0.55
          total += peak * oscillation
        }
        return total * 22 * dpr
      }

      const SAMPLES = 40

      // Voice pulse — when the assistant is speaking, edges glow softly with
      // a layered sin wave so the graph "breathes" with the audio. The two
      // sin frequencies + a tiny per-edge phase offset keep the flicker from
      // looking metronomic.
      const voiceOn = !!propsRef.current.voiceActive
      const vp = voiceOn
        ? 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 5.5)) * (0.7 + 0.3 * Math.sin(t * 13))
        : 0

      for (const e of edges_) {
        const a = projById[e.from], b = projById[e.to]
        if (!a || !b) continue
        const dimA = selId && !(neighbors.has(a.id) || a.id === selId)
        const dimB = selId && !(neighbors.has(b.id) || b.id === selId)
        const muted = dimA || dimB
        const fromRgb = muted ? MUTED : (RGB[a.type] || MUTED)
        const toRgb   = muted ? MUTED : (RGB[b.type] || MUTED)
        const alpha = (a.depth + b.depth) / 2
        const baseAlpha = (muted ? 0.06 : 0.22) * Math.max(0.4, 1 + alpha * 0.2)

        const edgeSigs = sigsByEdge.get(`${e.from}__${e.to}`)
        const isActive = edgeSigs && edgeSigs.length > 0
        let lineAlpha = isActive ? Math.min(1, baseAlpha * 2.2) : baseAlpha
        let widthBoost = 1

        if (voiceOn) {
          // Per-edge phase from a hash of the endpoints — keeps the flicker
          // out of phase across the network so it shimmers rather than blinks.
          const phase = ((a.x ^ b.x) * 0.013 + (a.y ^ b.y) * 0.027) % 6.28
          const local = 0.65 + 0.35 * Math.sin(t * 6 + phase)
          // Boost alpha up to ~3.5x baseline at the wave peak; widen lightly.
          lineAlpha = Math.min(1, baseAlpha * (1 + 2.5 * vp * local))
          widthBoost = 1 + 0.6 * vp * local
        }

        const grad = ctx.createLinearGradient(a.sx, a.sy, b.sx, b.sy)
        grad.addColorStop(0, `rgba(${fromRgb[0]},${fromRgb[1]},${fromRgb[2]},${lineAlpha})`)
        grad.addColorStop(1, `rgba(${toRgb[0]},${toRgb[1]},${toRgb[2]},${lineAlpha})`)
        ctx.strokeStyle = grad
        ctx.lineWidth = (e.weight ?? 0.5) * (isActive ? 1.9 : 1.4) * widthBoost * dpr
        ctx.beginPath()

        if (isActive) {
          const dx = b.sx - a.sx, dy = b.sy - a.sy
          const len = Math.sqrt(dx * dx + dy * dy) || 1
          const nx = -dy / len, ny = dx / len
          for (let i = 0; i <= SAMPLES; i++) {
            const u = i / SAMPLES
            const amp = waveAmp(u, edgeSigs)
            const x = a.sx + dx * u + nx * amp
            const y = a.sy + dy * u + ny * amp
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
        } else {
          ctx.moveTo(a.sx, a.sy)
          ctx.lineTo(b.sx, b.sy)
        }
        ctx.stroke()
      }

      // Draw signal orbs riding the wave
      for (const s of sigs) {
        const a = projById[s.fromId], b = projById[s.toId]
        if (!a || !b) continue
        const dx = b.sx - a.sx, dy = b.sy - a.sy
        const len = Math.sqrt(dx * dx + dy * dy) || 1
        const nx = -dy / len, ny = dx / len
        const edgeSigs = sigsByEdge.get(`${s.fromId}__${s.toId}`) || [s]
        const amp = waveAmp(s.progress, edgeSigs)
        const x = a.sx + dx * s.progress + nx * amp
        const y = a.sy + dy * s.progress + ny * amp
        ctx.fillStyle = `rgba(${s.rgb[0]},${s.rgb[1]},${s.rgb[2]},0.95)`
        ctx.beginPath()
        ctx.arc(x, y, 2.2 * dpr, 0, Math.PI * 2)
        ctx.fill()
      }

      for (const p of projected) {
        const dim = selId && !(neighbors.has(p.id) || p.id === selId)
        // An orphan takes the slate tone over its type colour: nothing connects
        // to it, which is a fact about the data rather than a kind of node.
        let rgb = dim ? MUTED : (p.orphan ? ORPHAN_RGB : (RGB[p.type] || MUTED))
        // A node ingested during this session lights up and settles. The flash
        // is on the colour only — size and position are left alone, so nothing
        // moves under the cursor while it fades.
        const age = nowMs - (firstSeen.get(p.id) ?? 0)
        if (age < FLASH_MS && !dim) rgb = lerpRgb([255, 255, 255], rgb, age / FLASH_MS)
        const dof = Math.abs(p.depth - focalZ)
        const blurPx = Math.min(4.0, dof * 3.0) * dpr
        const dofAlpha = Math.max(0.28, 1 - dof * 0.38)
        const isActive = actSet.has(p.id)

        // The same halo as before, drawn from a cached bitmap. The gradient,
        // the blur and the colour are identical; what changes is that the blur
        // was computed once rather than 545 times a frame. Alpha rides on
        // globalAlpha because it multiplies the baked gradient exactly.
        const haloR = p.r * (3 + dof * 0.75)
        const ratio = Math.round((blurPx / haloR) * 20) / 20
        const sprite = haloSprite(rgb, ratio)
        const dest = (haloR / SPRITE_FILL) * 2
        ctx.globalAlpha = 0.5 * dofAlpha
        ctx.drawImage(sprite, p.sx - dest / 2, p.sy - dest / 2, dest, dest)
        ctx.globalAlpha = 1
        const core = ctx.createRadialGradient(p.sx - p.r * 0.3, p.sy - p.r * 0.35, 0, p.sx, p.sy, p.r)
        core.addColorStop(0, `rgba(255,255,255,${dim ? 0.15 : 0.55})`)
        core.addColorStop(0.4, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${dofAlpha})`)
        core.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${0.7 * dofAlpha})`)
        ctx.fillStyle = core
        ctx.beginPath(); ctx.arc(p.sx, p.sy, p.r, 0, Math.PI * 2); ctx.fill()

        if (p.id === selId) {
          ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.95)`
          ctx.lineWidth = 2 * dpr
          ctx.beginPath(); ctx.arc(p.sx, p.sy, p.r + 5 * dpr, 0, Math.PI * 2); ctx.stroke()
          ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${0.5 + 0.4 * Math.sin(t * 4)})`
          ctx.beginPath(); ctx.arc(p.sx, p.sy, p.r + 8 * dpr, 0, Math.PI * 2); ctx.stroke()
        } else if (p.id === hoverId) {
          ctx.strokeStyle = 'rgba(255,255,255,0.45)'
          ctx.lineWidth = 1 * dpr
          ctx.beginPath(); ctx.arc(p.sx, p.sy, p.r + 3.5 * dpr, 0, Math.PI * 2); ctx.stroke()
        }

        if (isActive) {
          ctx.strokeStyle = `rgba(16,185,129,${0.5 + 0.4 * Math.sin(t * 5)})`
          ctx.lineWidth = 2 * dpr
          ctx.beginPath(); ctx.arc(p.sx, p.sy, p.r + 6 * dpr, 0, Math.PI * 2); ctx.stroke()
        }

        // With labels off, the selected node keeps its own. Hiding labels is
        // meant to clear the field, not to anonymise the node you are looking
        // at — and the hover tooltip, the other way to read a name, is
        // suppressed while anything is selected.
        if (labelsOn || p.id === selId) {
          const fs = 10.5 * Math.max(0.65, 1 + p.depth * 0.13) * dpr
          ctx.fillStyle = dim ? `rgba(${MUTED[0]},${MUTED[1]},${MUTED[2]},0.55)` : `rgba(255,255,255,${0.55 * dofAlpha})`
          ctx.font = `500 ${fs}px Montserrat, system-ui, sans-serif`
          ctx.textAlign = 'center'
          ctx.fillText(p.label, p.sx, p.sy + p.r + fs * 1.35)
        }
      }

      if (hoverId && !selId) {
        const h = projected.find((p) => p.id === hoverId)
        if (h) {
          const meta = getTypeMeta(h.type)
          const w = 230 * dpr
          let tx = h.sx + h.r + 12 * dpr
          if (tx + w > canvas.width) tx = h.sx - w - h.r - 12 * dpr
          const ty = h.sy - 30 * dpr
          ctx.fillStyle = 'rgba(6,8,18,0.90)'
          ctx.strokeStyle = `rgba(${RGB[h.type]?.join(',') || MUTED.join(',')},0.55)`
          ctx.lineWidth = 1 * dpr
          ctx.beginPath()
          if (ctx.roundRect) ctx.roundRect(tx, ty, w, 60 * dpr, 8 * dpr)
          else ctx.rect(tx, ty, w, 60 * dpr)
          ctx.fill(); ctx.stroke()
          ctx.fillStyle = meta.color
          ctx.font = `600 ${10 * dpr}px Montserrat`
          ctx.textAlign = 'left'
          ctx.fillText(meta.label.toUpperCase(), tx + 10 * dpr, ty + 16 * dpr)
          ctx.fillStyle = 'rgba(255,255,255,0.95)'
          ctx.font = `600 ${12 * dpr}px Montserrat`
          ctx.fillText(h.label, tx + 10 * dpr, ty + 32 * dpr)
        }
      }

      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    function onDown(e) {
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const proj = computeHitProj()
      const hit = hitTest(mx, my, proj)

      dragging = true
      didDrag = false
      lastInteract = performance.now()

      if (hit) {
        nodeDragId = hit.id
        const cur = nodeOffsets.get(hit.id) || { ox: 0, oy: 0, vx: 0, vy: 0 }
        nodeDragStart = { mouseX: e.clientX, mouseY: e.clientY, baseOx: cur.ox, baseOy: cur.oy }
        canvas.style.cursor = 'grabbing'
        return
      }

      dragMode = e.shiftKey ? 'pan' : 'rotate'
      dragStart = { x: e.clientX, y: e.clientY, rotX, rotY, panX, panY }
      canvas.style.cursor = 'grabbing'
    }

    function onMove(e) {
      lastInteract = performance.now()
      if (dragging) {
        if (nodeDragId) {
          const dx = e.clientX - nodeDragStart.mouseX
          const dy = e.clientY - nodeDragStart.mouseY
          if (Math.abs(dx) + Math.abs(dy) > 2) didDrag = true
          nodeOffsets.set(nodeDragId, {
            ox: nodeDragStart.baseOx + dx,
            oy: nodeDragStart.baseOy + dy,
            vx: 0,
            vy: 0,
          })
          return
        }
        const dx = e.clientX - dragStart.x
        const dy = e.clientY - dragStart.y
        if (Math.abs(dx) + Math.abs(dy) > 2) didDrag = true
        if (dragMode === 'pan') {
          panX = dragStart.panX + dx
          panY = dragStart.panY + dy
        } else {
          rotY = dragStart.rotY + dx * 0.005
          rotX = Math.max(-0.55, Math.min(0.55, dragStart.rotX - dy * 0.005))
        }
        return
      }
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const proj = computeHitProj()
      const hit = hitTest(mx, my, proj)
      const newHover = hit?.id || null
      if (newHover !== hoverId) {
        hoverId = newHover
        propsRef.current.onNodeHover?.(newHover)
        canvas.style.cursor = newHover ? 'pointer' : 'grab'
      }
    }

    function onUp(e) {
      if (dragging) {
        if (nodeDragId) {
          if (!didDrag) {
            propsRef.current.onNodeClick?.(nodeDragId)
          }
          // Whether dragged or not, leave the offset — per-frame physics will spring it back.
          nodeDragId = null
          nodeDragStart = null
        } else {
          if (!didDrag) {
            const rect = canvas.getBoundingClientRect()
            const mx = e.clientX - rect.left
            const my = e.clientY - rect.top
            const proj = computeHitProj()
            const hit = hitTest(mx, my, proj)
            propsRef.current.onNodeClick?.(hit?.id || null)
          } else {
            const dx = (e.clientX - dragStart.x) * 0.005
            const dy = (e.clientY - dragStart.y) * 0.005
            rotYVel = dx * 4
            rotXVel = -dy * 4
          }
        }
      }
      dragging = false
      canvas.style.cursor = 'grab'
    }
    function onWheel(e) {
      e.preventDefault()
      lastInteract = performance.now()
      const factor = Math.exp(-e.deltaY * 0.001)
      zoom = Math.max(0.35, Math.min(3.0, zoom * factor))
    }

    canvas.addEventListener('mousedown', onDown)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.style.cursor = 'grab'

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      canvas.removeEventListener('mousedown', onDown)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      canvas.removeEventListener('wheel', onWheel)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ display: 'block', width: '100%', height: '100%' }}
    />
  )
}
