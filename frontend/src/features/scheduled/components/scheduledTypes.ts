import type { ProviderId } from "@charan-interiors/contracts";

export type TaskFrequency = "daily" | "weekdays" | "weekly" | "monthly";

export interface ScheduledTask {
  id: string;
  title: string;
  prompt: string;
  icon: string;
  frequency: TaskFrequency;
  time: string;
  dayOfWeek?: string;
  dayOfMonth?: number;
  timezone?: string;
  isActive: boolean;
  createdAt: number;
  lastRun?: string;
  nextRun?: string;
  notifications?: "Important updates" | "Failed runs only";
  startInNewChat?: boolean;
  model?: string;
  customModel?: string;
  customProvider?: ProviderId;
  effort?: "Low" | "Medium" | "High";
  apiKey?: string;
  runOnThisComputer?: boolean;
  customWorkflowId?: string;
  customWorkflowTarget?: string;
}

export interface TaskTemplate {
  id: string;
  title: string;
  description: string;
  icon: string;
  suggestedFrequency: TaskFrequency;
  suggestedTime: string;
  suggestedDay?: string;
}

export const DEFAULT_TASK_TEMPLATES: TaskTemplate[] = [
  {
    id: "news-updates",
    title: "News updates",
    description: "Send me a daily roundup of news on topics I care about.",
    icon: "☀️",
    suggestedFrequency: "daily",
    suggestedTime: "8:00 AM",
  },
  {
    id: "email-monitor",
    title: "Email monitor",
    description: "Scan my emails and let me know anything that needs my attention",
    icon: "✉️",
    suggestedFrequency: "weekdays",
    suggestedTime: "9:00 AM",
  },
  {
    id: "weekend-reads",
    title: "Find weekend reads",
    description: "Send me a great article to read every Saturday.",
    icon: "📖",
    suggestedFrequency: "weekly",
    suggestedTime: "9:00 AM",
    suggestedDay: "Saturday",
  },
  {
    id: "price-alerts",
    title: "Price alerts",
    description: "Check prices daily and alert me when my item costs less.",
    icon: "🏷️",
    suggestedFrequency: "daily",
    suggestedTime: "12:00 PM",
  },
  {
    id: "find-concerts",
    title: "Find concerts",
    description: "Check weekly for new concerts that match my taste.",
    icon: "🎵",
    suggestedFrequency: "weekly",
    suggestedTime: "4:00 PM",
    suggestedDay: "Friday",
  },
  {
    id: "plan-weekend",
    title: "Plan my weekend",
    description: "Send me local weekend ideas every Thursday.",
    icon: "🎉",
    suggestedFrequency: "weekly",
    suggestedTime: "5:00 PM",
    suggestedDay: "Thursday",
  },
];
