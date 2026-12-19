// src/components/common/VirtualWindowList.tsx
import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
} from 'react';

export interface VirtualWindowListProps<T> {
  items: T[];
  estimateItemHeight: number;
  overscan?: number;
  className?: string;
  itemClassName?: string;
  renderItem: (item: T, index: number) => React.ReactNode;
  getItemKey?: (item: T, index: number) => string | number;
  /** When true (default), windowing activates on screens below 1024px. */
  mobileOnly?: boolean;
}

function getScrollParent(node: HTMLElement | null): HTMLElement | Window {
  if (!node) return window;
  let parent = node.parentElement;
  while (parent) {
    const { overflowY } = window.getComputedStyle(parent);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return parent;
    }
    parent = parent.parentElement;
  }
  return window;
}

export function VirtualWindowList<T>({
  items,
  estimateItemHeight,
  overscan = 3,
  className = '',
  itemClassName = '',
  renderItem,
  getItemKey,
  mobileOnly = true,
}: VirtualWindowListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollParentRef = useRef<HTMLElement | Window | null>(null);
  const measuredHeights = useRef<{ [index: number]: number }>({});
  const observerRef = useRef<ResizeObserver | null>(null);
  const nodeIndexMapRef = useRef<WeakMap<Element, number>>(new WeakMap());
  const observedNodesRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const refCallbacksRef = useRef<Map<number, (el: HTMLDivElement | null) => void>>(
    new Map()
  );

  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 1024;
  });

  const [range, setRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: Math.min(items.length, 12),
  });

  const lastWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 0
  );

  useEffect(() => {
    const checkMobile = () => {
      const currentWidth = window.innerWidth;
      if (currentWidth === lastWidthRef.current) return;
      lastWidthRef.current = currentWidth;
      const nextMobile = currentWidth < 1024;
      setIsMobile((prev) => (prev === nextMobile ? prev : nextMobile));
    };
    window.addEventListener('resize', checkMobile, { passive: true });
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const idx = nodeIndexMapRef.current.get(entry.target);
        if (idx !== undefined) {
          const nextH = entry.contentRect.height;
          if (nextH > 0) {
            measuredHeights.current[idx] = nextH;
          }
        }
      }
    });
    observerRef.current = ro;
    return () => {
      ro.disconnect();
      observerRef.current = null;
      observedNodesRef.current.clear();
    };
  }, []);

  const updateVisibleRange = useCallback(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const parent = scrollParentRef.current;

    let scrollTop = 0;
    let viewportHeight = window.innerHeight;

    if (parent && parent !== window) {
      const parentEl = parent as HTMLElement;
      const parentRect = parentEl.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      scrollTop = Math.max(0, parentRect.top - containerRect.top);
      viewportHeight = parentEl.clientHeight;
    } else {
      const containerRect = container.getBoundingClientRect();
      scrollTop = Math.max(0, -containerRect.top);
      viewportHeight = window.innerHeight;
    }

    let currentOffset = 0;
    let start = 0;
    let foundStart = false;
    let end = items.length;

    for (let i = 0; i < items.length; i++) {
      const h = measuredHeights.current[i] || estimateItemHeight;
      if (!foundStart && currentOffset + h >= scrollTop) {
        start = Math.max(0, i - overscan);
        foundStart = true;
      }
      if (foundStart && currentOffset > scrollTop + viewportHeight) {
        end = Math.min(items.length, i + overscan);
        break;
      }
      currentOffset += h;
    }

    setRange((prev) =>
      prev.start === start && prev.end === end ? prev : { start, end }
    );
  }, [items.length, estimateItemHeight, overscan]);

  useEffect(() => {
    if (mobileOnly && !isMobile) return;

    const scrollParent = getScrollParent(containerRef.current);
    scrollParentRef.current = scrollParent;

    let ticking = false;
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(() => {
          updateVisibleRange();
          ticking = false;
        });
      }
    };

    scrollParent.addEventListener('scroll', onScroll, { passive: true });
    let lastResizeWidth = window.innerWidth;
    const onHorizontalResize = () => {
      const w = window.innerWidth;
      if (w === lastResizeWidth) return;
      lastResizeWidth = w;
      onScroll();
    };
    window.addEventListener('resize', onHorizontalResize, { passive: true });

    updateVisibleRange();

    return () => {
      scrollParent.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onHorizontalResize);
    };
  }, [items.length, isMobile, mobileOnly, updateVisibleRange]);

  if (mobileOnly && !isMobile) {
    return (
      <div className={className}>
        {items.map((item, index) => (
          <React.Fragment key={getItemKey ? getItemKey(item, index) : index}>
            {renderItem(item, index)}
          </React.Fragment>
        ))}
      </div>
    );
  }

  let topSpacerHeight = 0;
  for (let i = 0; i < range.start; i++) {
    topSpacerHeight += measuredHeights.current[i] || estimateItemHeight;
  }

  let bottomSpacerHeight = 0;
  for (let i = range.end; i < items.length; i++) {
    bottomSpacerHeight += measuredHeights.current[i] || estimateItemHeight;
  }

  const visibleItems = items.slice(range.start, range.end);

  const getMeasureRef = (index: number) => {
    let cb = refCallbacksRef.current.get(index);
    if (!cb) {
      cb = (el: HTMLDivElement | null) => {
        const prevEl = observedNodesRef.current.get(index);
        if (prevEl && prevEl !== el) {
          observerRef.current?.unobserve(prevEl);
          observedNodesRef.current.delete(index);
        }
        if (el) {
          nodeIndexMapRef.current.set(el, index);
          observedNodesRef.current.set(index, el);
          observerRef.current?.observe(el);
        }
      };
      refCallbacksRef.current.set(index, cb);
    }
    return cb;
  };

  return (
    <div ref={containerRef} className={className}>
      {topSpacerHeight > 0 && (
        <div style={{ height: `${topSpacerHeight}px` }} aria-hidden="true" />
      )}
      {visibleItems.map((item, idx) => {
        const actualIndex = range.start + idx;
        const key = getItemKey ? getItemKey(item, actualIndex) : actualIndex;
        return (
          <div
            key={key}
            ref={getMeasureRef(actualIndex)}
            className={`[contain:layout_style] ${itemClassName}`.trim()}
          >
            {renderItem(item, actualIndex)}
          </div>
        );
      })}
      {bottomSpacerHeight > 0 && (
        <div style={{ height: `${bottomSpacerHeight}px` }} aria-hidden="true" />
      )}
    </div>
  );
}

export default VirtualWindowList;
