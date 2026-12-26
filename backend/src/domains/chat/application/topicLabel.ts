const MAX_TOPIC_LABEL_CHARS = 300;

/** The topic as the app shows it. Learners also paste whole exercises after a command. */
export function topicLabel(topic: string | undefined): string | undefined {
  if (!topic || topic.length <= MAX_TOPIC_LABEL_CHARS) return topic;
  return `${topic.slice(0, MAX_TOPIC_LABEL_CHARS - 1).trimEnd()}…`;
}
