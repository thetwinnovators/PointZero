// src/components/ui/Loading.jsx

import { Loader2 } from 'lucide-react';
import { useEffect } from 'react';

/**
 * LoadingSpinner
 * Animated spinner icon with optional timeout callback
 * @param {Object} props
 * @param {'sm' | 'md'} props.size - Icon size (default: 'md')
 * @param {Function} [props.onTimeout] - Called after 30 seconds of being mounted
 * @param {string} [props.className] - Additional CSS classes
 */
export function LoadingSpinner({ size = 'md', onTimeout, className = '' }) {
  const isSm       = size === 'sm'
  const sizeClasses = isSm ? 'w-4 h-4' : 'w-6 h-6'
  const iconPx      = isSm ? 16 : 24

  useEffect(() => {
    if (!onTimeout) return
    const id = setTimeout(onTimeout, 30_000)
    return () => clearTimeout(id)
  }, [onTimeout])

  return (
    <span
      className={`inline-block ${sizeClasses} ${className}`}
      aria-label="Loading"
      role="status"
    >
      <Loader2
        size={iconPx}
        className="animate-spin text-[color:var(--color-text-tertiary)]"
      />
    </span>
  )
}

/**
 * LoadingSkeleton
 * Skeleton placeholder with animated shimmer
 * @param {Object} props
 * @param {number} [props.lines=3] - Number of skeleton rows
 * @param {string} [props.className] - Additional CSS classes for wrapper
 */
export function LoadingSkeleton({ lines = 3, className = '' }) {
  const rows = Array.from({ length: lines }, (_, i) => ({
    id: i,
    isLast: i === lines - 1,
  }));

  return (
    <div className={className} aria-hidden="true">
      {rows.map(({ id, isLast }) => (
        <div
          key={id}
          className={`fm-skeleton rounded ${isLast ? 'w-3/4' : 'w-full'} h-4 ${
            id < lines - 1 ? 'mb-2' : ''
          }`}
        />
      ))}
    </div>
  );
}

// Named exports only — import { LoadingSpinner, LoadingSkeleton } from './Loading'
