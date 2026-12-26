export const LATEST_SCROLL_THRESHOLD_PX = 112;
/** Safari rounds each measurement, which leaves up to this much at the very bottom. */
const BOTTOM_ROUNDING_PX = 2;

export interface ScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

export interface ScrollAnchor {
  element: {
    isConnected: boolean;
    getBoundingClientRect(): { top: number };
  };
  viewportOffset: number;
  resolveElement?: () => ScrollAnchor["element"] | null;
}

export interface ScrollContainer {
  scrollTop: number;
  getBoundingClientRect(): { top: number };
}

export function isNearLatest({ scrollHeight, scrollTop, clientHeight }: ScrollMetrics): boolean {
  return scrollHeight - scrollTop - clientHeight < LATEST_SCROLL_THRESHOLD_PX;
}

export interface FollowLatestState {
  shouldFollow: boolean;
  observedUserMessageId?: string;
}

/**
 * Follow re-arms only when a new user turn arrives. Assistant streaming and
 * content resizes leave the state untouched, so a learner who scrolled up
 * during a response is not pulled back to the bottom.
 */
export function rearmFollowForNewUserTurn(
  state: FollowLatestState,
  latestUserMessageId: string | undefined
): FollowLatestState {
  if (latestUserMessageId === state.observedUserMessageId) return state;
  return { shouldFollow: true, observedUserMessageId: latestUserMessageId };
}

const FOLLOW_EASE_MS = 90;
/** Safari keeps whole pixels only, so with the page zoomed out a smaller step can round to none. */
const MIN_FOLLOW_STEP_PX = 3;

/**
 * Next scroll position while following an answer. Gliding there keeps lines readable; jumping a
 * whole line, table or code block at a time does not. A gap over a screen is closed at once.
 */
export function nextFollowScrollTop(
  { scrollHeight, scrollTop, clientHeight }: ScrollMetrics,
  elapsedMs: number
): number {
  const bottom = scrollHeight - clientHeight;
  const distance = bottom - scrollTop;
  if (distance <= MIN_FOLLOW_STEP_PX || distance > clientHeight) return bottom;
  const eased = distance * (1 - Math.exp(-elapsedMs / FOLLOW_EASE_MS));
  return scrollTop + Math.max(MIN_FOLLOW_STEP_PX, eased);
}

/**
 * Follow after the position changed: moving up stops it, even close to the bottom, and moving down
 * to the latest content starts it again.
 */
export function applyManualScrollFollow(
  state: FollowLatestState,
  previous: ScrollMetrics,
  current: ScrollMetrics
): FollowLatestState {
  const isAtBottom =
    current.scrollHeight - current.clientHeight - current.scrollTop <= BOTTOM_ROUNDING_PX;
  // A shorter answer or a taller window also lowers `scrollTop`, without anyone moving up.
  const movedUp =
    current.scrollHeight >= previous.scrollHeight && current.scrollTop < previous.scrollTop - 1;
  const movedDown = current.scrollTop > previous.scrollTop;

  let { shouldFollow } = state;
  if (isAtBottom || (movedDown && isNearLatest(current))) shouldFollow = true;
  else if (movedUp) shouldFollow = false;
  return shouldFollow === state.shouldFollow ? state : { ...state, shouldFollow };
}

/** Puts the line being read back where it was. `zoom` is the page's, see `pageZoom`. */
export function preserveScrollAnchor(
  scrollContainer: ScrollContainer,
  anchor: ScrollAnchor,
  zoom: number
): number {
  const element = anchor.element.isConnected ? anchor.element : anchor.resolveElement?.();
  if (!element?.isConnected) return 0;
  const currentOffset =
    element.getBoundingClientRect().top - scrollContainer.getBoundingClientRect().top;
  const adjustment = (currentOffset - anchor.viewportOffset) / zoom;
  if (adjustment !== 0) scrollContainer.scrollTop += adjustment;
  return adjustment;
}
