// src/pointzero/NotFound.jsx — any path that is not a PointZero route.
import { Link, useLocation } from 'react-router-dom'

export default function NotFound() {
  const { pathname } = useLocation()
  return (
    <div className="mx-auto mt-24 max-w-lg px-6 text-center" role="alert">
      <h1 className="mb-2 text-h2 text-heading">Page not found</h1>
      <p className="mb-6 text-body text-ink">
        There is no page at <code className="rounded-xs bg-subtle px-1">{pathname}</code> in PointZero.
      </p>
      <Link to="/ideas" data-pz-id="notfound.ideas" className="text-body text-primary underline underline-offset-2">Go to your projects</Link>
    </div>
  )
}
