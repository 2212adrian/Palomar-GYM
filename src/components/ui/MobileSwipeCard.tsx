import React, { useRef, useState } from 'react';
import { motion, useMotionValue, useTransform } from 'motion/react';

export interface MobileSwipeActionConfig {
  label: string;
  icon: React.ReactNode;
  bgClassName: string;
  onTrigger: () => void;
  disabled?: boolean;
  /**
   * When true alongside disabled/locked state, still lets the user swipe to reveal
   * the locked indicator and fire onTrigger (e.g., to show a reason toast).
   */
  allowLockedSwipe?: boolean;
}

export interface MobileSwipeCardProps {
  enabled?: boolean;
  swipeRightAction?: MobileSwipeActionConfig;
  swipeLeftAction?: MobileSwipeActionConfig;
  onCardClick?: () => void;
  cardRef?: React.Ref<HTMLDivElement>;
  className?: string;
  wrapperClassName?: string;
  threshold?: number;
  children: React.ReactNode;
}

/**
 * Reusable mobile-only swipeable card matching TimelineCard's motion physics.
 * - Swipe right reveals the left-side track (positive X offset).
 * - Swipe left reveals the right-side track (negative X offset).
 * - Guards against accidental tap firing immediately after a horizontal swipe.
 */
export const MobileSwipeCard: React.FC<MobileSwipeCardProps> = ({
  enabled = true,
  swipeRightAction,
  swipeLeftAction,
  onCardClick,
  cardRef,
  className = '',
  wrapperClassName = '',
  threshold = 65,
  children,
}) => {
  const x = useMotionValue(0);
  const didDragRef = useRef(false);
  const resetTimerRef = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const canSwipeRight = Boolean(
    enabled &&
      swipeRightAction &&
      (!swipeRightAction.disabled || swipeRightAction.allowLockedSwipe)
  );
  const canSwipeLeft = Boolean(
    enabled &&
      swipeLeftAction &&
      (!swipeLeftAction.disabled || swipeLeftAction.allowLockedSwipe)
  );
  const isDragActive = canSwipeRight || canSwipeLeft;

  const rightTrackOpacity = useTransform(x, [15, 60], [0, 1]);
  const leftTrackOpacity = useTransform(x, [-60, -15], [1, 0]);

  const handleDragStart = () => {
    didDragRef.current = true;
    setIsDragging(true);
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  };

  const handleDragEnd = (_event: any, info: { offset: { x: number } }) => {
    setIsDragging(false);

    if (canSwipeRight && swipeRightAction && info.offset.x > threshold) {
      swipeRightAction.onTrigger();
    } else if (canSwipeLeft && swipeLeftAction && info.offset.x < -threshold) {
      swipeLeftAction.onTrigger();
    }

    resetTimerRef.current = window.setTimeout(() => {
      didDragRef.current = false;
      resetTimerRef.current = null;
    }, 180);
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (didDragRef.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onCardClick?.();
  };

  return (
    <div
      className={`relative overflow-hidden rounded-2xl w-full ${wrapperClassName}`}
    >
      {/* Background swipe action tracks */}
      {isDragActive && (
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-2xl pointer-events-none select-none z-0 overflow-hidden bg-slate-200 dark:bg-[#0c0e12]"
        >
          {canSwipeRight && swipeRightAction && (
            <motion.div
              style={{ opacity: rightTrackOpacity }}
              className={`absolute inset-y-0 left-0 flex items-center gap-1.5 pl-5 text-white text-[11px] font-heading tracking-wider font-extrabold uppercase w-1/2 ${swipeRightAction.bgClassName}`}
            >
              {swipeRightAction.icon}
              <span>{swipeRightAction.label}</span>
            </motion.div>
          )}

          {canSwipeLeft && swipeLeftAction && (
            <motion.div
              style={{ opacity: leftTrackOpacity }}
              className={`absolute inset-y-0 right-0 flex items-center justify-end gap-1.5 pr-5 text-white text-[11px] font-heading tracking-wider font-extrabold uppercase w-1/2 ${swipeLeftAction.bgClassName}`}
            >
              <span>{swipeLeftAction.label}</span>
              {swipeLeftAction.icon}
            </motion.div>
          )}
        </div>
      )}

      {/* Draggable foreground card */}
      <motion.div
        ref={cardRef}
        style={{ x: isDragActive ? x : 0 }}
        drag={isDragActive ? 'x' : false}
        dragDirectionLock
        dragConstraints={{
          left: canSwipeLeft ? -100 : 0,
          right: canSwipeRight ? 100 : 0,
        }}
        dragElastic={{
          left: canSwipeLeft ? 0.2 : 0,
          right: canSwipeRight ? 0.2 : 0,
        }}
        dragSnapToOrigin
        dragTransition={{ bounceStiffness: 500, bounceDamping: 32 }}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onClick={handleClick}
        className={`relative z-10 touch-pan-y will-change-transform ${
          isDragging ? 'cursor-grabbing' : ''
        } ${className}`}
      >
        {children}
      </motion.div>
    </div>
  );
};
