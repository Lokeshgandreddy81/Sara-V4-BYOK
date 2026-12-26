import type { LiveChatProgress } from "../components/thinkingProgress";
import { currentStep, statusText } from "../components/answerTimeline";

export interface PinnedChecklistStep {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "done" | "failed";
}

export interface PinnedPlanView {
  focusPhrase: string;
  steps: PinnedChecklistStep[];
  completedCount: number;
  totalCount: number;
  elapsedSeconds: number;
}

const SWARM_PHASE_LABELS: Record<string, string> = {
  planning: "Planning specialist agents",
  spawning: "Launching specialist agents",
  deliberating: "Deliberating across specialists",
  handoffs: "Executing specialist handoffs",
  synthesizing: "Synthesizing final response",
  completed: "Swarm complete",
  failed: "Swarm stopped with errors",
  cancelled: "Swarm stopped",
};

export function derivePinnedPlanView(
  progress: LiveChatProgress | null | undefined,
  elapsedSeconds: number
): PinnedPlanView | null {
  if (!progress) return null;

  if (progress.mode === "tasks") {
    const steps: PinnedChecklistStep[] = progress.tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status:
        task.status === "completed"
          ? "done"
          : task.status === "in_progress"
            ? "in_progress"
            : "pending",
    }));
    const active = progress.tasks.find((t) => t.status === "in_progress");
    const completedCount = steps.filter((s) => s.status === "done").length;
    const focusPhrase =
      active?.title ||
      (completedCount === steps.length && steps.length > 0
        ? "Finalizing response"
        : "Working through plan");
    return {
      focusPhrase,
      steps,
      completedCount,
      totalCount: steps.length,
      elapsedSeconds,
    };
  }

  if (progress.mode === "swarm") {
    const steps: PinnedChecklistStep[] = progress.swarm.agents.map((agent) => ({
      id: agent.id,
      title: agent.name,
      status:
        agent.status === "completed"
          ? "done"
          : agent.status === "running"
            ? "in_progress"
            : agent.status === "failed" ||
                agent.status === "cancelled" ||
                agent.status === "timed_out"
              ? "failed"
              : "pending",
    }));
    const runningAgent = progress.swarm.agents.find((a) => a.status === "running");
    const completedCount = steps.filter((s) => s.status === "done").length;
    const phaseText = SWARM_PHASE_LABELS[progress.swarm.phase] || "Coordinating agents";
    const focusPhrase = runningAgent ? `${phaseText} · ${runningAgent.name}` : phaseText;
    return {
      focusPhrase,
      steps,
      completedCount,
      totalCount: steps.length,
      elapsedSeconds,
    };
  }

  // status mode
  const step = currentStep(progress.activities ?? []);
  const focusPhrase = step
    ? [step.label, step.target].filter(Boolean).join(" · ")
    : (statusText(progress) ?? "Thinking");

  return {
    focusPhrase,
    steps: [],
    completedCount: 0,
    totalCount: 0,
    elapsedSeconds,
  };
}
