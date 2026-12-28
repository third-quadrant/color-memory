// One elapsed-time clock for animation frames and the fallback deadline. Cancelling
// it never calls the finish callback; a hidden/throttled tab catches up on return.
export const RUSH_MS = 340;
export function playTimeline(duration: number, update: (progress: number) => void, done: () => void, leadIn = 0) {
  const start = performance.now() + leadIn;
  let active = true;
  let frame = 0;
  let timeout = 0;
  let rush: { at: number; from: number; for: number } | undefined;

  function progressNow() {
    const now = performance.now();
    if (!rush) return Math.min(1, (now - start) / duration);
    const share = Math.min(1, (now - rush.at) / rush.for);
    return share === 1 ? 1 : rush.from + (1 - rush.from) * share * (2 - share);
  }

  function stop() {
    active = false;
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    document.removeEventListener("visibilitychange", sync);
  }

  function sync() {
    if (!active) return;
    cancelAnimationFrame(frame);
    const progress = progressNow();
    if (progress > 0) update(progress);
    if (progress === 1) {
      stop();
      done();
    } else {
      frame = requestAnimationFrame(sync);
    }
  }

  function checkDeadline() {
    const remaining = (rush ? rush.at + rush.for : start + duration) - performance.now();
    if (active && remaining > 0) timeout = window.setTimeout(checkDeadline, Math.ceil(remaining));
    else sync();
  }

  frame = requestAnimationFrame(sync);
  timeout = window.setTimeout(checkDeadline, duration + leadIn);
  document.addEventListener("visibilitychange", sync);
  /** Runs what is left in `ms` instead of cutting to the end. */
  const hurry = (ms: number) => {
    if (!active || rush) return;
    rush = { at: performance.now(), from: Math.max(0, progressNow()), for: ms };
    clearTimeout(timeout);
    timeout = window.setTimeout(checkDeadline, ms);
  };
  return Object.assign(stop, { hurry });
}

const MOTION_KEY = "color-memory.effects.v1";
export function readMotionEnabled() {
  try { return localStorage.getItem(MOTION_KEY) !== "off"; } catch { return true; }
}
export function saveMotionEnabled(on: boolean) {
  try {
    localStorage.setItem(MOTION_KEY, on ? "on" : "off");
  } catch { /* The current session still respects the choice. */ }
}
// Starts at a measured pace and decelerates continuously to zero. Both the score
// and target color use this curve so neither reveal finishes ahead of the other.
export const scoreRevealProgress = (t: number) => t >= 1 ? 1 : t * (1.55 - t * (.1 + .45 * t));

// Only the last part of each increment scrolls; higher places move on carries.
export function scoreDigitFrame(value: number, place: number) {
  const index = Math.floor(value / place);
  const t = Math.max(0, 1 - ((index + 1) * place - value) / .82);
  return {
    current: index === 0 && place > 1 ? "" : String(index % 10),
    next: String((index + 1) % 10),
    shift: t * t * (3 - 2 * t),
  };
}

export function playScreenMotion(elements: HTMLElement[], exit: boolean, duration: number, done: () => void) {
  const rest = { opacity: 1, transform: "translateY(0)" };
  const frames = exit
    ? [rest, { opacity: 0, transform: "translateY(-14px)" }]
    : [{ opacity: 0, transform: "translateY(18px)" }, rest];
  const animations = elements.map(element => element.animate(frames,
    { duration, easing: "cubic-bezier(.33, .12, .25, 1)", fill: "both" }));
  let active = true;
  function finish() {
    if (!active) return;
    active = false;
    done();
  }
  const deadline = window.setTimeout(finish, duration + 55);
  void Promise.allSettled(animations.map(animation => animation.finished)).then(finish);
  return () => {
    active = false;
    window.clearTimeout(deadline);
    animations.forEach(animation => animation.cancel());
  };
}

/** A short knock that dies out. The colors themselves are never tinted. */
export function jolt(element: HTMLElement | null, force: number) {
  const at = (x: number, y: number, scale = 1) => ({ transform: `translate(${x * force}px, ${y * force}px) scale(${1 + (scale - 1) * force})` });
  element?.animate([at(0, 0), at(-7, 5, 1.012), at(6, -4, 1.006), at(-4, 2), at(2, -1), at(0, 0)], { duration: 380, easing: "ease-out" });
}
