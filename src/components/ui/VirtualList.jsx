// src/components/ui/VirtualList.jsx
// A thin wrapper around @tanstack/react-virtual for fixed-height row lists.
//
// Usage:
//   <VirtualList
//     items={myArray}
//     rowHeight={52}
//     renderRow={(item, index) => <MyRow key={item.id} item={item} />}
//     className="overflow-y-auto"
//     style={{ height: '100%' }}
//   />
//
// For dynamic row heights, pass estimateRowHeight instead of rowHeight.
import { useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

export default function VirtualList({
  items,
  rowHeight,
  estimateRowHeight,
  renderRow,
  className = '',
  style = {},
  overscan = 5,
}) {
  const parentRef = useRef(null)

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: estimateRowHeight ?? (() => rowHeight ?? 52),
    overscan,
    getItemKey: (index) => items[index]?.id ?? index,
  })

  const totalSize = virtualizer.getTotalSize()
  const virtualItems = virtualizer.getVirtualItems()

  return (
    <div ref={parentRef} className={`overflow-y-auto ${className}`} style={style}>
      {/* Spacer div establishes total scroll height */}
      <div style={{ height: totalSize, width: '100%', position: 'relative' }}>
        {virtualItems.map((vItem) => (
          <div
            key={vItem.key}
            data-index={vItem.index}
            ref={virtualizer.measureElement}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${vItem.start}px)`,
            }}
          >
            {renderRow(items[vItem.index], vItem.index)}
          </div>
        ))}
      </div>
    </div>
  )
}
