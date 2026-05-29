export default function RouteSuspenseFallback() {
  return (
    <div className="canvas-content">
      <div className="canvas-sheet">
        <div className="skeleton-bar skeleton-bar--lg mb-6" />
        <div className="flex gap-3 mb-8">
          <div className="skeleton-bar skeleton-bar--sm" style={{ width: '8rem' }} />
          <div className="skeleton-bar skeleton-bar--sm" style={{ width: '5rem' }} />
          <div className="skeleton-bar skeleton-bar--sm" style={{ width: '6rem' }} />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="canvas-card p-4" style={{ height: 120 }}>
              <div className="skeleton-bar skeleton-bar--sm mb-3" style={{ animationDelay: `${i * 60}ms` }} />
              <div className="skeleton-bar skeleton-bar--md" style={{ animationDelay: `${i * 60 + 30}ms` }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
