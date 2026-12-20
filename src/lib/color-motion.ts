// One elapsed-time clock for animation frames and the fallback deadline. Cancelling
// it never calls the finish callback; a hidden/throttled tab catches up on return.
export function playTimeline(duration: number, update: (progress: number) => void, done: () => void, leadIn = 0) {
  const start = performance.now() + leadIn;
  let active = true;
  let frame = 0;
  let timeout = 0;

  function stop() {
    active = false;
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    document.removeEventListener("visibilitychange", sync);
  }

  function sync() {
    if (!active) return;
    cancelAnimationFrame(frame);
    const progress = Math.min(1, (performance.now() - start) / duration);
    if (progress > 0) update(progress);
    if (progress === 1) {
      stop();
      done();
    } else {
      frame = requestAnimationFrame(sync);
    }
  }

  function checkDeadline() {
    const remaining = start + duration - performance.now();
    if (active && remaining > 0) timeout = window.setTimeout(checkDeadline, Math.ceil(remaining));
    else sync();
  }

  frame = requestAnimationFrame(sync);
  timeout = window.setTimeout(checkDeadline, duration + leadIn);
  document.addEventListener("visibilitychange", sync);
  return stop;
}

const motionQuery = () => window.matchMedia("(prefers-reduced-motion: reduce)");
export const systemReducesMotion = () => motionQuery().matches;
export function watchMotionPreference(onChange: () => void) {
  const query = motionQuery();
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const MOTION_KEY = "color-memory.effects.v1";
export function readMotionOverride() {
  try { return localStorage.getItem(MOTION_KEY) === "on"; } catch { return false; }
}
export function saveMotionOverride(on: boolean) {
  try {
    if (on) localStorage.setItem(MOTION_KEY, "on");
    else localStorage.removeItem(MOTION_KEY);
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
