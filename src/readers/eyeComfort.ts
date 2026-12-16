/**
 * Eye Comfort: a warm colour multiplied over the page. Multiply keeps black black and
 * pulls blue out of everything lighter, so white paper turns cream / amber and light
 * text on a dark theme turns warm, without changing contrast much. Same maths on every
 * WebView (WebKit on macOS and Linux, Chromium on Windows).
 */
export function eyeComfortColor(warmth: number): string {
  const w = Math.max(0, Math.min(1, warmth));
  // subtle cream (255,244,214) → deep amber (255,190,110)
  const g = Math.round(244 - 54 * w);
  const b = Math.round(214 - 104 * w);
  return `rgb(255, ${g}, ${b})`;
}
