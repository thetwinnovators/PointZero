import { useLocation } from 'react-router-dom'

// Key-based remount: React unmounts the old div and mounts a fresh one on each
// navigation. This is atomic — no setTimeout, no content-swap state, no frames
// where the container is empty. CSS handles the animation via .page-transition--in.
//
// noTransition: skip the fade entirely (used for pages that manage their own
// render loop, e.g. the 3D Flow Graph canvas).
export default function PageTransition({ children, className = '', noTransition = false }) {
  const location = useLocation()
  const animClass = noTransition ? '' : 'page-transition--in'
  return (
    <div
      key={location.pathname}
      className={`page-transition ${animClass} ${className}`.trim()}
    >
      {children}
    </div>
  )
}
