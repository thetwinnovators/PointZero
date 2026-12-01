// src/pointzero/NotFound.jsx — any path that is not a PointZero route.
import { Link, useLocation } from 'react-router-dom'

export default function NotFound() {
  const { pathname } = useLocation()
  return (
    <div className="max-w-lg mx-auto mt-24 text-center" role="alert">
      <h1 className="text-[22px] font-semibold text-white/90 mb-2">Page not found</h1>
      <p className="text-[13px] text-white/50 mb-6">
        There is no page at <code className="text-white/70">{pathname}</code> in PointZero.
      </p>
      <Link to="/venture-flow" className="text-[13px] underline text-white/70 hover:text-white">Go to your ideas</Link>
    </div>
  )
}
