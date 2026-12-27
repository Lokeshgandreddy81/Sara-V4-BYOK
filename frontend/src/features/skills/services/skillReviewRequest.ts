const REVIEW_EVENT = "sara:review-skill";

/** Shows a skill's review on top of the chat. */
export function openSkillReview(skillId: string): void {
  window.dispatchEvent(new CustomEvent(REVIEW_EVENT, { detail: skillId }));
}

export function onSkillReviewRequested(show: (skillId: string) => void): () => void {
  const handle = (event: Event) => show((event as CustomEvent<string>).detail);
  window.addEventListener(REVIEW_EVENT, handle);
  return () => window.removeEventListener(REVIEW_EVENT, handle);
}
