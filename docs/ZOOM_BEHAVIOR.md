# Page zoom behavior

The user requested restrictions for both mobile pinch zoom and desktop page zoom.

- Root viewport requests a scale of 1 with minimum/maximum scale 1 and user scaling disabled.
- Touch actions permit horizontal/vertical single-finger panning and inherit into nested scrolling panels.
- One root ZoomGuard handles Ctrl/Cmd plus/minus, modifier-wheel, multi-touch and WebKit gesture events. Listeners are removed on unmount; normal typing, scrolling, copy/paste and Ctrl/Cmd+0 reset are preserved.
- Inputs and textareas use 16px on small screens to avoid small-input focus magnification, retaining 14px from the sm breakpoint.

These are page-level restrictions. Browser menus, saved site zoom, browser accessibility overrides and operating-system magnification remain under the user's control. Disabling page zoom reduces accessibility and is not a security control.

## Verification

- Typecheck and ESLint passed.
- In the local browser at its default 1280px desktop viewport, Ctrl+= and Ctrl+- left visual viewport scale and device pixel ratio at 1.
- At a 390px mobile viewport, rendered metadata includes the requested scale limits; input text is 16px and computed touch-action is pan-x pan-y.
- Normal scrolling moved the homepage from scrollY 0 to 844 while scale remained 1. The temporary viewport override was reset after testing.
- Physical mobile pinch gestures and all native browser menus were not tested. Modifier-wheel cancellation is implemented but was not exercised with a physical mouse/trackpad.
- A screenshot of the mobile form is in zoom-verification/mobile-login.jpg.

Verification above was completed locally on codex/restrict-page-zoom before Git publication. The zoom change targets main after security audit PR #10 was merged. No production deployment or database migration was initiated for this change.
