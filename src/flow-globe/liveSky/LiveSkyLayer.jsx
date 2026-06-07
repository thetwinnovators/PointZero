// src/flow-globe/liveSky/LiveSkyLayer.jsx
// Renders live aircraft on the 3D globe as screen-projected SVG overlays.
// Uses the same label-projection pattern as FlowGlobe.jsx (project every 50ms).
// This component mounts inside FlowGlobe and receives a globeRef + flights.

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

// ── Airplane SVG path (top-down silhouette, nose-up, same as design asset) ───
const PLANE_PATH = 'M462.947 792.686C432.816 787.396 407.19 782.095 406 780.904C403.868 778.772 418.149 698.614 420.661 698.614C423.061 698.614 507.613 764.091 515.852 772.33C524.168 780.646 526.569 793.465 520.877 799.157C519.146 800.888 493.078 797.976 462.947 792.686ZM718.981 578.641C712.166 575.843 645.073 544.068 569.886 508.03C494.699 471.992 431.762 442.172 430.027 441.762C428.292 441.352 426.894 400.416 426.921 350.792L426.97 260.566L441.728 272.159C449.844 278.535 460.634 287.882 465.706 292.93C474.675 301.846 475.021 301.855 478.323 293.025C481.172 285.406 483.605 283.667 493.431 282.228C499.872 281.284 509.155 282.417 514.059 284.746C522.104 288.566 522.991 291.489 523.136 314.661L523.296 340.344L556.14 367.657L588.984 394.97L594.152 387.219C600.22 378.116 618.751 374.617 629.027 380.632C634.083 383.593 635.887 390.739 636.422 409.94L637.13 435.333L682.38 472.468C707.267 492.892 729.844 513.25 732.552 517.708C738.099 526.84 739.734 575.366 734.666 580.434C732.854 582.246 725.796 581.439 718.981 578.641ZM368.942 834.311C359.604 834.311 353.891 817.741 341.956 756.049C334.757 718.84 327.797 680.426 326.49 670.687C322.976 644.517 322.468 117.682 325.926 86.0122C329.956 49.0991 338.712 24.0401 352.344 10.4082C358.427 4.32575 365.877 -0.348691 368.9 0.0204649C386.08 2.11776 400.771 23.7349 408.87 58.8318C414.168 81.7959 416.953 621.313 412.003 666.014C407.078 710.499 383.234 823.308 377.557 828.986C374.628 831.915 370.751 834.311 368.942 834.311ZM278.579 792.225C243.245 798.313 220.654 800.338 217.972 797.656C215.62 795.304 215.002 788.731 216.599 783.049C219.221 773.716 224.178 769.142 267.925 735.687C294.558 715.319 317.024 698.646 317.849 698.634C318.675 698.622 322.851 717.492 327.13 740.566L334.91 782.518L278.579 792.225ZM163.248 511.013C82.2622 549.44 13.7436 581.4 10.9848 582.033C2.97928 583.872 1.27341 579.805 0.28938 556.535C-1.18689 521.619 1.05017 518.221 54.8474 473.68L101.071 435.41L101.244 412.52C101.444 386.133 107.887 376.901 125.713 377.457C134.559 377.733 138.889 379.955 143.206 386.431L148.944 395.037L181.594 368.331L214.244 341.625L214.961 315.899C215.356 301.749 217.496 288.356 219.717 286.134C224.572 281.279 251.279 280.741 255.839 285.408C257.613 287.235 259.678 291.446 260.416 294.779C261.553 299.913 265.537 297.814 286.485 281.047L311.212 261.255L311.542 350.978C311.723 400.326 311.562 440.801 311.183 440.923C310.805 441.044 244.233 472.585 163.248 511.013Z'

const TIER_HEX = { teal: '#2dd4bf', indigo: '#818cf8', rose: '#fb7185' }
const GLOBE_R  = 100

function geoToVec3(lat, lng) {
  const φ = (lat * Math.PI) / 180
  const λ = (lng * Math.PI) / 180
  return new THREE.Vector3(
    Math.cos(φ) * Math.sin(λ),
    Math.sin(φ),
    Math.cos(φ) * Math.cos(λ),
  )
}

// Dead-reckoning interpolation between refreshes
function interpolatePosition(flight, msSinceUpdate) {
  if (!msSinceUpdate || msSinceUpdate > 60_000) return { lat: flight.lat, lng: flight.lng }
  const speed  = flight.speed ?? 0       // knots
  const hdg    = flight.heading ?? 0     // degrees
  if (speed < 10) return { lat: flight.lat, lng: flight.lng }

  const distKm  = (speed * 1.852) * (msSinceUpdate / 3_600_000)   // nm→km/h * hours
  const R       = 6371
  const hdgRad  = (hdg * Math.PI) / 180
  const latRad  = (flight.lat * Math.PI) / 180
  const lngRad  = (flight.lng * Math.PI) / 180
  const d       = distKm / R

  const newLatRad = Math.asin(
    Math.sin(latRad) * Math.cos(d) + Math.cos(latRad) * Math.sin(d) * Math.cos(hdgRad)
  )
  const newLngRad = lngRad + Math.atan2(
    Math.sin(hdgRad) * Math.sin(d) * Math.cos(latRad),
    Math.cos(d) - Math.sin(latRad) * Math.sin(newLatRad)
  )

  return {
    lat: (newLatRad * 180) / Math.PI,
    lng: ((newLngRad * 180) / Math.PI + 540) % 360 - 180,
  }
}

// ── Component ─────────────────────────────────────────────────────────────────

export function LiveSkyLayer({ globeRef, flights, expandedId, onAircraftClick }) {
  const [screenAircraft, setScreenAircraft] = useState([])
  const flightsRef    = useRef(flights)
  const lastUpdatedRef = useRef(Date.now())

  useEffect(() => {
    flightsRef.current = flights
    lastUpdatedRef.current = Date.now()
  }, [flights])

  // Project aircraft to screen coords every 50ms (same cadence as label overlay)
  useEffect(() => {
    const id = setInterval(() => {
      const globe = globeRef.current
      if (!globe) return
      const camera   = globe.camera?.()
      const renderer = globe.renderer?.()
      if (!camera || !renderer) return

      const cw      = renderer.domElement.clientWidth
      const ch      = renderer.domElement.clientHeight
      const camNorm = camera.position.clone().normalize()
      const msSince = Date.now() - lastUpdatedRef.current

      const projected = flightsRef.current.flatMap(f => {
        const { lat, lng } = interpolatePosition(f, msSince)
        // Altitude elevation: 1 unit ≈ 1000ft; commercial cruise ~35-42k ft → ~1.035–1.042
        const altFactor = 1 + Math.min((f.altitude ?? 35000) / 1_000_000, 0.06)
        const v = geoToVec3(lat, lng).multiplyScalar(GLOBE_R * altFactor)
        if (v.clone().normalize().dot(camNorm) < 0.1) return []  // back-hemisphere cull
        const p = v.project(camera)
        return [{
          ...f,
          _lat: lat,
          _lng: lng,
          x: (p.x * 0.5 + 0.5) * cw,
          y: (-p.y * 0.5 + 0.5) * ch,
        }]
      })

      setScreenAircraft(projected)
    }, 50)
    return () => clearInterval(id)
  }, [globeRef])

  if (screenAircraft.length === 0) return null

  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      {screenAircraft.map(f => {
        const color    = TIER_HEX[f.tier] ?? '#8a93ad'
        const isRel    = !!f.matchType  // all in the scored list are relevant
        const isExpand = expandedId === f.callsign
        const size     = f.altitude < 10000 ? 28 : 22  // bigger on approach
        const opacity  = isRel ? 1 : 0.45

        return (
          <div
            key={f.callsign}
            style={{
              position:      'absolute',
              left:          f.x,
              top:           f.y,
              transform:     'translate(-50%, -50%)',
              pointerEvents: 'auto',
              cursor:        'pointer',
            }}
            onClick={() => onAircraftClick?.(f.callsign)}
            title={`${f.flightNo} ${f.origin ?? '?'} → ${f.destination ?? '?'}`}
          >
            {/* Pulse ring for relevant flights */}
            {isRel && (
              <div style={{
                position:     'absolute',
                left: '50%', top: '50%',
                width:        size * 1.8,
                height:       size * 1.8,
                marginLeft:   -(size * 1.8) / 2,
                marginTop:    -(size * 1.8) / 2,
                borderRadius: '50%',
                border:       `1.5px solid ${color}`,
                opacity:      isExpand ? 0.9 : 0.45,
                animation:    'lspulse 2.2s infinite ease-out',
                pointerEvents: 'none',
              }} />
            )}

            {/* Airplane glyph */}
            <svg
              viewBox="0 0 738 835"
              width={size}
              height={size}
              style={{
                color:    isRel ? color : '#566079',
                opacity,
                transform: `rotate(${f.heading ?? 0}deg)`,
                filter:    isRel ? `drop-shadow(0 0 ${isExpand ? 8 : 5}px ${color})` : 'none',
                display:   'block',
              }}
              aria-label={`${f.flightNo} aircraft`}
            >
              <path fill="currentColor" d={PLANE_PATH} />
            </svg>

            {/* Callsign label on hover/expand */}
            {isExpand && (
              <div style={{
                position:   'absolute',
                left:       size + 4,
                top:        '50%',
                transform:  'translateY(-50%)',
                whiteSpace: 'nowrap',
                fontSize:   10,
                fontWeight: 600,
                color:      '#dbe4f7',
                textShadow: '0 1px 4px #000',
                pointerEvents: 'none',
              }}>
                {f.flightNo}
                {f.destination && <span style={{ color, marginLeft: 4 }}>→ {f.destination}</span>}
              </div>
            )}
          </div>
        )
      })}

      <style>{`
        @keyframes lspulse {
          0%   { transform: scale(0.55); opacity: 0.75; }
          100% { transform: scale(1.7);  opacity: 0; }
        }
      `}</style>
    </div>
  )
}
