// Lightweight, safe Android/mobile haptic feedback wrapper (no-op on desktop or unsupported WebViews)

function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore permission or unsupported browser errors
  }
}

/** Subtle tick for fast-scroll boundaries, swipe thresholds, or column zoom snaps */
export function hapticTick() {
  vibrate(8);
}

/** Crisp tap for long-press multi-select start or button press */
export function hapticTap() {
  vibrate(14);
}

/** Pleasant confirmation pulse for Restore / Keep / Refresh */
export function hapticSuccess() {
  vibrate([12, 30, 18]);
}

/** Distinct double-tap pulse for Move to Trash / Reject */
export function hapticWarning() {
  vibrate([18, 25, 12]);
}
