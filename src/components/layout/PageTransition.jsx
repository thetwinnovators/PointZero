import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

export default function PageTransition({ children, className = '' }) {
  const location = useLocation()
  const [phase, setPhase] = useState('idle')
  const [displayChildren, setDisplayChildren] = useState(children)
  const prevChildrenRef = useRef(children)
  const pendingChildren = useRef(children)

  useEffect(() => {
    pendingChildren.current = children
    // Show the OLD page during the out-phase
    setDisplayChildren(prevChildrenRef.current)
    setPhase('out')
    const swap = setTimeout(() => {
      prevChildrenRef.current = pendingChildren.current
      setDisplayChildren(pendingChildren.current)
      setPhase('in')
    }, 140)
    const settle = setTimeout(() => {
      setPhase('idle')
    }, 320)
    return () => { clearTimeout(swap); clearTimeout(settle) }
  }, [location.pathname])

  return (
    <div
      className={`page-transition page-transition--${phase} ${className}`.trim()}
      style={{ '--fade-out': '140ms', '--fade-in': '180ms' }}
    >
      {displayChildren}
    </div>
  )
}
