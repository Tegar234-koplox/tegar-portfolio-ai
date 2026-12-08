'use client';

import { useEffect } from 'react';

const zoomKeys = new Set(['+', '=', '-', '_']);
const zoomCodes = new Set(['NumpadAdd', 'NumpadSubtract']);

// Browser menus, saved site zoom and operating-system magnification remain user-controlled.
export function ZoomGuard() {
  useEffect(() => {
    const options: AddEventListenerOptions = { capture: true, passive: false };
    const prevent = (event: Event) => {
      if (event.cancelable) event.preventDefault();
    };
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) prevent(event);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      // Keep normal typing, AltGr, copy/paste and Ctrl/Cmd+0 reset available.
      if ((event.ctrlKey || event.metaKey) && !event.altKey &&
          (zoomKeys.has(event.key) || zoomCodes.has(event.code))) {
        prevent(event);
      }
    };
    const handleTouch = (event: TouchEvent) => {
      if (event.touches.length > 1) prevent(event);
    };

    document.addEventListener('wheel', handleWheel, options);
    document.addEventListener('keydown', handleKeyDown, options);
    document.addEventListener('touchstart', handleTouch, options);
    document.addEventListener('touchmove', handleTouch, options);
    document.addEventListener('gesturestart', prevent, options);
    document.addEventListener('gesturechange', prevent, options);

    return () => {
      document.removeEventListener('wheel', handleWheel, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('touchstart', handleTouch, true);
      document.removeEventListener('touchmove', handleTouch, true);
      document.removeEventListener('gesturestart', prevent, true);
      document.removeEventListener('gesturechange', prevent, true);
    };
  }, []);

  return null;
}
