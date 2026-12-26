/**
 * Sara is zoomed, to 0.85 on desktop unless the person changed it. Pointer positions, the size of
 * the window and `getBoundingClientRect` count pixels on the screen. Styles, `offsetWidth` and
 * scroll positions count pixels before the zoom. Whoever turns the first into the second has to
 * divide by the zoom, which the functions below do.
 */
export function pageZoom(): number {
  return Number(document.documentElement.style.zoom) || 1;
}

/** Where something is, in the pixels that styles count in. */
export function pageRect(target: Element | Range): DOMRect {
  const { left, top, width, height } = target.getBoundingClientRect();
  const zoom = pageZoom();
  return new DOMRect(left / zoom, top / zoom, width / zoom, height / zoom);
}

/** The size of the window, in the pixels that styles count in. */
export function pageSize(): { width: number; height: number } {
  const zoom = pageZoom();
  return { width: window.innerWidth / zoom, height: window.innerHeight / zoom };
}

/** Where the pointer is, in the pixels that styles count in. */
export function pagePoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
  const zoom = pageZoom();
  return { x: event.clientX / zoom, y: event.clientY / zoom };
}
