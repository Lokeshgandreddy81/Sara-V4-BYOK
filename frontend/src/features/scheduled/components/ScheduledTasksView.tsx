import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Search,
  Plus,
  SlidersHorizontal,
  X,
  Play,
  Trash2,
  CheckCircle2,
  Pause,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Check,
  Pencil,
  Copy,
  Download,
  RotateCw,
  Calendar,
  Clock,
  MessageSquarePlus,
  Activity,
  History,
  AlertCircle,
  KeyRound,
  MoreHorizontal,
} from "lucide-react";
import { type ScheduledTaskRunRecord } from "@charan-interiors/contracts";
import { getProviderChatRequestConfig, useModelCatalog } from "../../customize/publicApi";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { CreatorLogo } from "../../benchmarks/publicApi";
import { ClockIcon } from "./ClockIcon";
import { ScheduledIntroModal } from "./ScheduledIntroModal";
import { useFeatureIntroModal } from "../../../app/hooks/useFeatureIntroModal";
import { AssistantResponse } from "../../chat";
import {
  type ScheduledTask,
  type TaskTemplate,
  type TaskFrequency,
  DEFAULT_TASK_TEMPLATES,
} from "./scheduledTypes";
import {
  createScheduledTask,
  deleteScheduledTask,
  listScheduledTasks,
  listScheduledTaskRuns,
  normalizeTimeForSelection,
  resolveModelCreator,
  runScheduledTask,
  scheduledModelName,
  scheduledRunMessage,
  taskInput,
  updateScheduledTask,
} from "../services/scheduledTasksApi";

/**
 * Provider request config for a scheduled task. A custom-model task stays bound to the
 * provider it was saved with; when the browser's current custom provider differs, the
 * browser key and endpoint are withheld so another provider's key is never sent under it.
 */
function scheduledTaskProviderConfig(
  task: Pick<ScheduledTask, "model" | "customModel" | "customProvider">,
  userId: string | null
) {
  const model = task.model || "gpt-6-astra";
  const config = getProviderChatRequestConfig(model, userId);
  if (model !== "custom-model" || !task.customProvider) return config;
  const headers = { ...config.headers };
  if (task.customProvider !== config.customModelFields.customProvider) {
    delete headers["x-provider-key"];
    delete headers["x-provider-base-url"];
  }
  return {
    ...config,
    headers,
    customModelFields: { customModel: task.customModel, customProvider: task.customProvider },
  };
}

export interface ScheduledTasksViewProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToChat?: (initialPrompt?: string) => void;
  onNavigateToProviders: () => void;
  openedFromChat?: boolean;
  isEmbedded?: boolean;
}

const REPEAT_OPTIONS: { label: string; value: TaskFrequency }[] = [
  { label: "Daily", value: "daily" },
  { label: "Weekdays", value: "weekdays" },
  { label: "Weekly", value: "weekly" },
  { label: "Monthly", value: "monthly" },
];

// All 15-minute time increments from 12:00 AM to 11:45 PM (96 intervals)
const TIME_OPTIONS: string[] = (() => {
  const list: string[] = [];
  for (let h = 0; h < 24; h++) {
    for (const m of [0, 15, 30, 45]) {
      const period = h < 12 ? "AM" : "PM";
      const displayH = h === 0 ? 12 : h > 12 ? h - 12 : h;
      list.push(`${displayH}:${m.toString().padStart(2, "0")} ${period}`);
    }
  }
  return list;
})();

function getFriendlyTimezone(tz: string): string {
  if (!tz) return "";
  if (tz.includes("Calcutta") || tz.includes("Kolkata")) return "India Time";
  if (tz.includes("New_York")) return "Eastern Time";
  if (tz.includes("Chicago")) return "Central Time";
  if (tz.includes("Denver")) return "Mountain Time";
  if (tz.includes("Los_Angeles")) return "Pacific Time";
  if (tz.includes("London")) return "UK Time";
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      timeZoneName: "longGeneric",
    });
    const part = formatter.formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
    if (part && !part.startsWith("GMT") && !part.startsWith("UTC")) {
      return part.replace("Standard Time", "Time");
    }
  } catch {
    // Fall back to simple city label on formatting errors
  }
  return tz.replace(/_/g, " ").split("/").pop() || tz;
}

const DAYS_OF_WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const ScheduledTasksView: React.FC<ScheduledTasksViewProps> = ({
  isOpen,
  onClose,
  onNavigateToChat: _onNavigateToChat,
  onNavigateToProviders,
  openedFromChat = false,
  isEmbedded = false,
}) => {
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [mobileShowTemplates, setMobileShowTemplates] = useState(false);
  const { isOpen: isIntroOpen, closeIntro: handleCloseIntro } = useFeatureIntroModal("scheduled");
  const { user, loading: authLoading } = useChatAuth();
  const currentUserId = user?.uid ?? null;
  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;
  const [isLoadingTasks, setIsLoadingTasks] = useState(true);
  const [tasksOwnerId, setTasksOwnerId] = useState<string | null>(currentUserId);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

  // Execution Modal state
  const [executingTask, setExecutingTask] = useState<ScheduledTask | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionOutput, setExecutionOutput] = useState<string>("");
  const [executionRunRecord, setExecutionRunRecord] = useState<ScheduledTaskRunRecord | null>(null);
  const [executionTimerSeconds, setExecutionTimerSeconds] = useState(0);

  // Runs history for selected task
  const [runsForSelectedTask, setRunsForSelectedTask] = useState<ScheduledTaskRunRecord[]>([]);
  const [isLoadingRuns, setIsLoadingRuns] = useState(false);
  const runsRequestIdRef = useRef(0);

  // Delete confirmation modal state
  const [taskPendingDelete, setTaskPendingDelete] = useState<ScheduledTask | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Clipboard copy state
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null);
  const [copiedRunOutputId, setCopiedRunOutputId] = useState<string | null>(null);

  // Toast notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

  // Search state
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Filter state (All, Active, Paused, Workflow-bound, Failed)
  const [filterMode, setFilterMode] = useState<"all" | "active" | "paused" | "workflow" | "failed">(
    "all"
  );
  const [lastRunStatusByTaskId, setLastRunStatusByTaskId] = useState<Record<string, string>>({});
  const [isRetryingFailed, setIsRetryingFailed] = useState(false);
  const [runHistoryStatusFilter, setRunHistoryStatusFilter] = useState<
    "all" | "succeeded" | "failed"
  >("all");
  const [runHistorySearch, setRunHistorySearch] = useState("");
  const [isBulkToggling, setIsBulkToggling] = useState(false);
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);

  // Task actions dropdown menu state
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement>(null);

  // Modal creation state
  const [modalTitle, setModalTitle] = useState("");
  const [modalPrompt, setModalPrompt] = useState("");
  const [modalCustomWorkflowId, setModalCustomWorkflowId] = useState("");
  const [modalCustomWorkflowTarget, setModalCustomWorkflowTarget] = useState("");
  const [customWorkflows, setCustomWorkflows] = useState<
    Array<{ id: string; name: string; description: string; steps: unknown[] }>
  >([]);
  const [modalIcon, setModalIcon] = useState("⏱️");
  const [isIconPickerOpen, setIsIconPickerOpen] = useState(false);
  const [modalFrequency, setModalFrequency] = useState<TaskFrequency>("daily");
  const [modalTime, setModalTime] = useState("9:00 AM");
  const [modalDay, setModalDay] = useState("Monday");
  const [modalDayOfMonth, setModalDayOfMonth] = useState(1);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(true);
  const [isRepeatDropdownOpen, setIsRepeatDropdownOpen] = useState(false);
  const [isDayDropdownOpen, setIsDayDropdownOpen] = useState(false);
  const [isTimeDropdownOpen, setIsTimeDropdownOpen] = useState(false);

  // Advanced settings state
  const [runOnThisComputer, setRunOnThisComputer] = useState(true);
  const [notificationsMode, setNotificationsMode] = useState<
    "Important updates" | "Failed runs only"
  >("Important updates");
  const [isNotificationsDropdownOpen, setIsNotificationsDropdownOpen] = useState(false);
  const [startInNewChat, setStartInNewChat] = useState(false);
  const [selectedModel, setSelectedModel] = useState("gpt-6-astra");
  const { models } = useModelCatalog(isOpen);
  const scheduledModelIds = useMemo(
    () => models.filter((model) => model.id !== "custom-model").map((model) => model.id),
    [models]
  );
  const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false);
  const [selectedEffort, setSelectedEffort] = useState<"Low" | "Medium" | "High">("Medium");
  const [isEffortDropdownOpen, setIsEffortDropdownOpen] = useState(false);
  const [modalApiKey, setModalApiKey] = useState("");
  const [isSavingTask, setIsSavingTask] = useState(false);

  const repeatDropdownRef = useRef<HTMLDivElement>(null);
  const dayDropdownRef = useRef<HTMLDivElement>(null);
  const timeDropdownRef = useRef<HTMLDivElement>(null);
  const notificationsDropdownRef = useRef<HTMLDivElement>(null);
  const modelDropdownRef = useRef<HTMLDivElement>(null);
  const effortDropdownRef = useRef<HTMLDivElement>(null);
  const modalInputRef = useRef<HTMLTextAreaElement>(null);
  const iconPickerRef = useRef<HTMLDivElement>(null);
  const selectedTimeItemRef = useRef<HTMLButtonElement>(null);
  const timeListRef = useRef<HTMLDivElement>(null);

  // Timezone label
  const timezoneLabel = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  }, []);

  const friendlyTimezone = useMemo(() => {
    return getFriendlyTimezone(timezoneLabel);
  }, [timezoneLabel]);

  // Keyboard navigation: Escape key closes active menus, dropdowns, modal or window
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isIntroOpen) {
          handleCloseIntro();
        } else if (taskPendingDelete) {
          setTaskPendingDelete(null);
        } else if (isFilterMenuOpen) {
          setIsFilterMenuOpen(false);
        } else if (isActionsMenuOpen) {
          setIsActionsMenuOpen(false);
        } else if (
          isRepeatDropdownOpen ||
          isDayDropdownOpen ||
          isTimeDropdownOpen ||
          isNotificationsDropdownOpen ||
          isModelDropdownOpen ||
          isEffortDropdownOpen ||
          isIconPickerOpen
        ) {
          setIsRepeatDropdownOpen(false);
          setIsDayDropdownOpen(false);
          setIsTimeDropdownOpen(false);
          setIsNotificationsDropdownOpen(false);
          setIsModelDropdownOpen(false);
          setIsEffortDropdownOpen(false);
          setIsIconPickerOpen(false);
        } else if (isCreateModalOpen) {
          setIsCreateModalOpen(false);
        } else if (executingTask) {
          setExecutingTask(null);
        } else {
          onClose();
        }
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isOpen,
    onClose,
    isCreateModalOpen,
    executingTask,
    taskPendingDelete,
    isFilterMenuOpen,
    isActionsMenuOpen,
    isRepeatDropdownOpen,
    isDayDropdownOpen,
    isTimeDropdownOpen,
    isNotificationsDropdownOpen,
    isModelDropdownOpen,
    isEffortDropdownOpen,
    isIconPickerOpen,
    isIntroOpen,
    handleCloseIntro,
  ]);

  // Focus search input
  useEffect(() => {
    if (isSearchOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isSearchOpen]);

  // Close filter menu and actions menu on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setIsFilterMenuOpen(false);
      }
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setIsActionsMenuOpen(false);
      }
    };
    if (isFilterMenuOpen || isActionsMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [isFilterMenuOpen, isActionsMenuOpen]);

  // Auto-focus instructions input when modal opens
  useEffect(() => {
    if (isCreateModalOpen) {
      setTimeout(() => {
        modalInputRef.current?.focus();
      }, 50);
    }
  }, [isCreateModalOpen]);

  // Auto-scroll to selected time when time dropdown opens
  useEffect(() => {
    if (isTimeDropdownOpen) {
      setTimeout(() => {
        selectedTimeItemRef.current?.scrollIntoView({
          block: "center",
          behavior: "instant",
        });
      }, 20);
    }
  }, [isTimeDropdownOpen]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleOutsideDropdownClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (repeatDropdownRef.current && !repeatDropdownRef.current.contains(target)) {
        setIsRepeatDropdownOpen(false);
      }
      if (dayDropdownRef.current && !dayDropdownRef.current.contains(target)) {
        setIsDayDropdownOpen(false);
      }
      if (timeDropdownRef.current && !timeDropdownRef.current.contains(target)) {
        setIsTimeDropdownOpen(false);
      }
      if (notificationsDropdownRef.current && !notificationsDropdownRef.current.contains(target)) {
        setIsNotificationsDropdownOpen(false);
      }
      if (modelDropdownRef.current && !modelDropdownRef.current.contains(target)) {
        setIsModelDropdownOpen(false);
      }
      if (effortDropdownRef.current && !effortDropdownRef.current.contains(target)) {
        setIsEffortDropdownOpen(false);
      }
      if (iconPickerRef.current && !iconPickerRef.current.contains(target)) {
        setIsIconPickerOpen(false);
      }
    };
    if (
      isRepeatDropdownOpen ||
      isDayDropdownOpen ||
      isTimeDropdownOpen ||
      isNotificationsDropdownOpen ||
      isModelDropdownOpen ||
      isEffortDropdownOpen ||
      isIconPickerOpen
    ) {
      document.addEventListener("mousedown", handleOutsideDropdownClick);
      return () => document.removeEventListener("mousedown", handleOutsideDropdownClick);
    }
  }, [
    isRepeatDropdownOpen,
    isDayDropdownOpen,
    isTimeDropdownOpen,
    isNotificationsDropdownOpen,
    isModelDropdownOpen,
    isEffortDropdownOpen,
    isIconPickerOpen,
  ]);

  // Live timer for execution modal
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    if (isExecuting) {
      setExecutionTimerSeconds(0);
      interval = setInterval(() => {
        setExecutionTimerSeconds((sec) => sec + 1);
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isExecuting]);

  // Clear account-owned task state immediately when identity changes.
  useEffect(() => {
    setTasks([]);
    setTasksOwnerId(currentUserId);
    setSelectedTaskId(null);
    setRunsForSelectedTask([]);
    setIsLoadingRuns(false);
    setIsLoadingTasks(false);
    setIsCreateModalOpen(false);
    setEditingTaskId(null);
    setModalTitle("");
    setModalPrompt("");
    setModalApiKey("");
    setExecutingTask(null);
    setIsExecuting(false);
    setExecutionOutput("");
    setExecutionRunRecord(null);
    setTaskPendingDelete(null);
    setToastMessage(null);
    setIsSavingTask(false);
    setIsDeleting(false);
  }, [currentUserId]);

  // Load tasks on open for the account captured by this request.
  useEffect(() => {
    if (!isOpen) return;
    if (authLoading) return;
    if (!currentUserId) {
      setTasks([]);
      setTasksOwnerId(null);
      setSelectedTaskId(null);
      setRunsForSelectedTask([]);
      setIsLoadingTasks(false);
      return;
    }
    let active = true;
    setIsLoadingTasks(true);
    void listScheduledTasks(currentUserId)
      .then((loaded) => {
        if (!active || currentUserIdRef.current !== currentUserId) return;
        setTasks(loaded);
        setTasksOwnerId(currentUserId);
        if (loaded.length > 0) {
          setSelectedTaskId((current) => {
            if (current) return current;
            return typeof window !== "undefined" && window.innerWidth >= 768 ? loaded[0].id : null;
          });
        }
      })
      .catch((error: unknown) => {
        if (active && currentUserIdRef.current === currentUserId)
          showToast(error instanceof Error ? error.message : "Could not load scheduled tasks.");
      })
      .finally(() => {
        if (active && currentUserIdRef.current === currentUserId) setIsLoadingTasks(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, authLoading, currentUserId, showToast]);

  useEffect(() => {
    if (!isOpen || authLoading || !currentUserId) return;
    let cancelled = false;
    void authenticatedChatFetch("/api/chat/plugins/custom-workflows", {}, currentUserId)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            workflows?: Array<{ id: string; name: string; description: string; steps: unknown[] }>;
          } | null
        ) => {
          if (!cancelled && Array.isArray(data?.workflows)) {
            setCustomWorkflows(data.workflows);
          }
        }
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isOpen, authLoading, currentUserId]);

  // Fetch run history whenever selected task changes
  const fetchTaskRuns = useCallback(async (userId: string, taskId: string) => {
    const requestId = ++runsRequestIdRef.current;
    setIsLoadingRuns(true);
    try {
      const runs = await listScheduledTaskRuns(userId, taskId);
      if (requestId === runsRequestIdRef.current && currentUserIdRef.current === userId) {
        setRunsForSelectedTask(runs);
      }
    } catch {
      if (requestId === runsRequestIdRef.current && currentUserIdRef.current === userId) {
        setRunsForSelectedTask([]);
      }
    } finally {
      if (requestId === runsRequestIdRef.current && currentUserIdRef.current === userId) {
        setIsLoadingRuns(false);
      }
    }
  }, []);

  useEffect(() => {
    if (selectedTaskId && currentUserId && !authLoading && tasksOwnerId === currentUserId) {
      void fetchTaskRuns(currentUserId, selectedTaskId);
    } else {
      runsRequestIdRef.current += 1;
      setRunsForSelectedTask([]);
      setIsLoadingRuns(false);
    }
    return () => {
      runsRequestIdRef.current += 1;
    };
  }, [selectedTaskId, currentUserId, authLoading, tasksOwnerId, fetchTaskRuns]);

  // Keep scheduled execution results current while the page stays open.
  useEffect(() => {
    if (!isOpen || authLoading || !currentUserId || tasksOwnerId !== currentUserId) return;
    let active = true;
    let timeoutId: number | undefined;

    const refreshScheduledData = async () => {
      try {
        const [latestTasks, latestRuns] = await Promise.all([
          listScheduledTasks(currentUserId),
          selectedTaskId
            ? listScheduledTaskRuns(currentUserId, selectedTaskId)
            : Promise.resolve(null),
        ]);
        if (!active || currentUserIdRef.current !== currentUserId) return;
        setTasks(latestTasks);
        setTasksOwnerId(currentUserId);
        if (latestRuns) setRunsForSelectedTask(latestRuns);
      } catch {
        // A transient polling failure should not interrupt the schedule view.
      }

      if (active) {
        timeoutId = window.setTimeout(() => void refreshScheduledData(), 5_000);
      }
    };

    timeoutId = window.setTimeout(() => void refreshScheduledData(), 5_000);
    return () => {
      active = false;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [isOpen, selectedTaskId, currentUserId, authLoading, tasksOwnerId]);

  // Track latest run status per task for failed-run filtering & bulk retry
  useEffect(() => {
    if (!isOpen || !currentUserId || authLoading || tasksOwnerId !== currentUserId) return;
    if (tasks.length === 0) {
      setLastRunStatusByTaskId({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      tasks.map(async (t) => {
        try {
          const taskRuns = await listScheduledTaskRuns(currentUserId, t.id);
          return [t.id, taskRuns[0]?.status ?? ""] as const;
        } catch {
          return [t.id, ""] as const;
        }
      })
    ).then((entries) => {
      if (cancelled || currentUserIdRef.current !== currentUserId) return;
      const next: Record<string, string> = {};
      for (const [id, status] of entries) {
        if (status) next[id] = status;
      }
      setLastRunStatusByTaskId(next);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentUserId, authLoading, tasksOwnerId, tasks]);

  const failedTasks = useMemo(
    () => tasks.filter((t) => lastRunStatusByTaskId[t.id] === "failed"),
    [tasks, lastRunStatusByTaskId]
  );

  // Filtered upcoming tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      const matchesSearch =
        searchQuery.trim() === "" ||
        t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.prompt.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesFilter =
        filterMode === "all" ||
        (filterMode === "active" && t.isActive) ||
        (filterMode === "paused" && !t.isActive) ||
        (filterMode === "workflow" && Boolean(t.customWorkflowId)) ||
        (filterMode === "failed" && lastRunStatusByTaskId[t.id] === "failed");

      return matchesSearch && matchesFilter;
    });
  }, [tasks, searchQuery, filterMode, lastRunStatusByTaskId]);

  // Selected task reference
  const selectedTask = useMemo(() => {
    return tasks.find((t) => t.id === selectedTaskId) || null;
  }, [tasks, selectedTaskId]);

  // Copy helper
  const handleCopyText = useCallback((text: string, id: string, type: "prompt" | "output") => {
    void navigator.clipboard.writeText(text);
    if (type === "prompt") {
      setCopiedPromptId(id);
      setTimeout(() => setCopiedPromptId(null), 2000);
    } else {
      setCopiedRunOutputId(id);
      setTimeout(() => setCopiedRunOutputId(null), 2000);
    }
  }, []);

  // Open modal pre-filled from template
  const handleOpenFromTemplate = (tmpl: TaskTemplate) => {
    setMobileShowTemplates(false);
    setEditingTaskId(null);
    setModalTitle(tmpl.title);
    setModalPrompt(tmpl.description);
    setModalCustomWorkflowId("");
    setModalCustomWorkflowTarget("");
    setModalIcon(tmpl.icon);
    setModalFrequency(tmpl.suggestedFrequency);
    setModalTime(normalizeTimeForSelection(tmpl.suggestedTime || "9:00 AM"));
    setModalDay(tmpl.suggestedDay || "Monday");
    setNotificationsMode("Important updates");
    setStartInNewChat(false);
    setSelectedModel("gpt-6-astra");
    setSelectedEffort("Medium");
    setModalApiKey("");
    setIsAdvancedOpen(true);
    setIsRepeatDropdownOpen(false);
    setIsTimeDropdownOpen(false);
    setIsNotificationsDropdownOpen(false);
    setIsModelDropdownOpen(false);
    setIsEffortDropdownOpen(false);
    setIsCreateModalOpen(true);
  };

  // Open empty modal
  const handleOpenNewTask = () => {
    setEditingTaskId(null);
    setModalTitle("");
    setModalPrompt("");
    setModalCustomWorkflowId("");
    setModalCustomWorkflowTarget("");
    setModalIcon("⏱️");
    setModalFrequency("daily");
    setModalTime("9:00 AM");
    setModalDay("Monday");
    setRunOnThisComputer(true);
    setNotificationsMode("Important updates");
    setStartInNewChat(false);
    setSelectedModel("gpt-6-astra");
    setSelectedEffort("Medium");
    setModalApiKey("");
    setIsAdvancedOpen(true);
    setIsRepeatDropdownOpen(false);
    setIsTimeDropdownOpen(false);
    setIsNotificationsDropdownOpen(false);
    setIsModelDropdownOpen(false);
    setIsEffortDropdownOpen(false);
    setIsCreateModalOpen(true);
  };

  const handleEditTask = (task: ScheduledTask) => {
    setEditingTaskId(task.id);
    setModalTitle(task.title);
    setModalPrompt(task.prompt);
    setModalCustomWorkflowId(task.customWorkflowId || "");
    setModalCustomWorkflowTarget(task.customWorkflowTarget || "");
    setModalIcon(task.icon);
    setModalFrequency(task.frequency);
    setModalTime(normalizeTimeForSelection(task.time));
    setModalDay(task.dayOfWeek || "Monday");
    setModalDayOfMonth(task.dayOfMonth ?? new Date(task.createdAt).getDate());
    setRunOnThisComputer(task.runOnThisComputer ?? true);
    setNotificationsMode(task.notifications || "Important updates");
    setStartInNewChat(Boolean(task.startInNewChat));
    setSelectedModel(task.model || "gpt-6-astra");
    setSelectedEffort(task.effort || "Medium");
    setModalApiKey(task.apiKey || "");
    setIsAdvancedOpen(true);
    setIsCreateModalOpen(true);
  };

  // Persist schedule
  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const userId = currentUserId;
    if (!userId) {
      showToast("Sign in to manage scheduled tasks.");
      return;
    }
    const selectedWorkflow = customWorkflows.find((w) => w.id === modalCustomWorkflowId);
    const workflowTarget = modalCustomWorkflowTarget.trim();
    const promptText =
      modalPrompt.trim() ||
      (selectedWorkflow
        ? `Run custom workflow "${selectedWorkflow.name}"${workflowTarget ? ` on ${workflowTarget}` : ""}`
        : "");
    if (!promptText) return;

    const derivedTitle =
      modalTitle.trim() ||
      selectedWorkflow?.name ||
      (promptText.length > 32 ? promptText.slice(0, 32) + "..." : promptText);

    const existingTask = tasks.find((task) => task.id === editingTaskId);
    const providerConfig =
      existingTask?.model === "custom-model" && selectedModel === "custom-model"
        ? scheduledTaskProviderConfig(existingTask, user?.uid ?? null)
        : getProviderChatRequestConfig(selectedModel, user?.uid ?? null);
    if (selectedModel === "custom-model" && !providerConfig.customModelFields.customModel) {
      showToast("Set a custom model ID in Customize → Providers before scheduling it.");
      return;
    }
    const resolvedKey = modalApiKey.trim() || providerConfig.headers["x-provider-key"];

    const draft: ScheduledTask = {
      id: existingTask?.id || "pending",
      title: derivedTitle,
      prompt: promptText,
      icon: modalIcon || "⏱️",
      frequency: modalFrequency,
      time: modalTime,
      dayOfWeek: modalFrequency === "weekly" ? modalDay : undefined,
      ...(modalFrequency === "monthly"
        ? { dayOfMonth: existingTask?.dayOfMonth ?? modalDayOfMonth }
        : {}),
      timezone: timezoneLabel,
      isActive: existingTask?.isActive ?? true,
      createdAt: existingTask?.createdAt ?? Date.now(),
      notifications: notificationsMode,
      startInNewChat,
      model: selectedModel,
      ...providerConfig.customModelFields,
      effort: selectedEffort,
      runOnThisComputer,
      ...(resolvedKey ? { apiKey: resolvedKey } : {}),
      ...(modalCustomWorkflowId ? { customWorkflowId: modalCustomWorkflowId } : {}),
      ...(modalCustomWorkflowId && workflowTarget ? { customWorkflowTarget: workflowTarget } : {}),
    };

    setIsSavingTask(true);
    try {
      const saved = existingTask
        ? await updateScheduledTask(userId, existingTask.id, draft, providerConfig.headers)
        : await createScheduledTask(userId, taskInput(draft), providerConfig.headers);
      if (currentUserIdRef.current !== userId) return;
      setTasks((prev) =>
        existingTask ? prev.map((task) => (task.id === saved.id ? saved : task)) : [saved, ...prev]
      );
      setSelectedTaskId(saved.id);
      setIsCreateModalOpen(false);
      showToast(existingTask ? "Task updated" : `Task "${saved.title}" scheduled`);
    } catch (error) {
      if (currentUserIdRef.current === userId) {
        showToast(error instanceof Error ? error.message : "Could not save this task.");
      }
    } finally {
      if (currentUserIdRef.current === userId) setIsSavingTask(false);
    }
  };

  const handleDuplicateTask = async (task: ScheduledTask) => {
    const userId = currentUserId;
    if (!userId) {
      showToast("Sign in to manage scheduled tasks.");
      return;
    }
    const cloneDraft: ScheduledTask = {
      ...task,
      id: "pending",
      title: `${task.title} (Copy)`,
      createdAt: Date.now(),
      lastRun: undefined,
      nextRun: undefined,
    };
    try {
      const saved = await createScheduledTask(userId, taskInput(cloneDraft));
      if (currentUserIdRef.current !== userId) return;
      setTasks((prev) => [saved, ...prev]);
      setSelectedTaskId(saved.id);
      showToast(`Duplicated "${task.title}"`);
    } catch (error) {
      if (currentUserIdRef.current === userId) {
        showToast(error instanceof Error ? error.message : "Could not duplicate this task.");
      }
    }
  };

  const handleExportTaskRuns = (task: ScheduledTask, format: "markdown" | "json") => {
    const runs = runsForSelectedTask.filter((run) => {
      if (runHistoryStatusFilter !== "all" && run.status !== runHistoryStatusFilter) {
        return false;
      }
      const q = runHistorySearch.trim().toLowerCase();
      if (q) {
        const hay = `${run.output ?? ""} ${run.error ?? ""} ${run.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const slug =
      task.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "scheduled-task";
    let content = "";
    let mimeType = "application/json;charset=utf-8";
    let ext = "json";
    if (format === "json") {
      content = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          task: {
            id: task.id,
            title: task.title,
            frequency: task.frequency,
            time: task.time,
            model: task.model,
            customWorkflowId: task.customWorkflowId ?? null,
            customWorkflowTarget: task.customWorkflowTarget ?? null,
          },
          runs,
        },
        null,
        2
      );
    } else {
      mimeType = "text/markdown;charset=utf-8";
      ext = "md";
      const lines: string[] = [
        `# ${task.title} — Execution History`,
        "",
        `- **Schedule:** ${task.frequency} at ${task.time}`,
        `- **Model:** ${task.customWorkflowId ? `Custom Workflow (${task.customWorkflowId})` : task.model || "default"}`,
        `- **Runs exported:** ${runs.length}`,
        "",
      ];
      for (const r of runs) {
        const ts = new Date(r.finishedAt ?? r.startedAt ?? r.createdAt).toISOString();
        lines.push(`## ${r.status.toUpperCase()} · ${ts} (${r.trigger})`);
        if (r.modelUsed) lines.push(`- **Model:** ${r.modelUsed}`);
        if (r.output) {
          lines.push("", r.output, "");
        } else if (r.error) {
          lines.push("", `> Error: ${r.error}`, "");
        }
      }
      content = lines.join("\n");
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}-runs.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${runs.length} run${runs.length === 1 ? "" : "s"} as ${ext.toUpperCase()}`);
  };

  // Toggle active / paused
  const handleToggleTaskActive = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const userId = currentUserId;
    if (!userId) {
      showToast("Sign in to manage scheduled tasks.");
      return;
    }
    const task = tasks.find((item) => item.id === id);
    if (!task) return;
    try {
      const updated = await updateScheduledTask(
        userId,
        id,
        { ...task, isActive: !task.isActive },
        scheduledTaskProviderConfig(task, userId).headers
      );
      if (currentUserIdRef.current !== userId) return;
      setTasks((prev) => prev.map((item) => (item.id === id ? updated : item)));
      showToast(updated.isActive ? `"${task.title}" resumed` : `"${task.title}" paused`);
    } catch (error) {
      if (currentUserIdRef.current === userId) {
        showToast(error instanceof Error ? error.message : "Could not update this task.");
      }
    }
  };

  const handleBulkSetActive = async (targetActive: boolean) => {
    const userId = currentUserId;
    if (!userId || isBulkToggling) return;
    const targets = tasks.filter((t) => t.isActive !== targetActive);
    if (targets.length === 0) return;
    setIsBulkToggling(true);
    try {
      const updatedList = await Promise.all(
        targets.map((t) =>
          updateScheduledTask(
            userId,
            t.id,
            { ...t, isActive: targetActive },
            scheduledTaskProviderConfig(t, userId).headers
          )
        )
      );
      if (currentUserIdRef.current !== userId) return;
      const updatedById = new Map(updatedList.map((u) => [u.id, u]));
      setTasks((prev) => prev.map((item) => updatedById.get(item.id) ?? item));
      showToast(
        targetActive
          ? `Resumed ${updatedList.length} scheduled task${updatedList.length === 1 ? "" : "s"}`
          : `Paused ${updatedList.length} scheduled task${updatedList.length === 1 ? "" : "s"}`
      );
    } catch (error) {
      if (currentUserIdRef.current === userId) {
        showToast(error instanceof Error ? error.message : "Could not update scheduled tasks.");
      }
    } finally {
      if (currentUserIdRef.current === userId) setIsBulkToggling(false);
    }
  };

  const handleRetryFailed = async () => {
    const userId = currentUserId;
    if (!userId || isRetryingFailed || failedTasks.length === 0) return;
    setIsRetryingFailed(true);
    let queued = 0;
    let succeeded = 0;
    let failed = 0;
    try {
      for (const task of failedTasks) {
        try {
          const providerConfig = scheduledTaskProviderConfig(task, userId);
          const effectiveKey = task.apiKey || providerConfig.headers["x-provider-key"];
          const effectiveBaseUrl = providerConfig.headers["x-provider-base-url"];
          const run = await runScheduledTask(userId, task.id, effectiveKey, effectiveBaseUrl);
          if (currentUserIdRef.current !== userId) return;
          setLastRunStatusByTaskId((prev) => ({ ...prev, [task.id]: run.status }));
          if (run.status === "failed") failed += 1;
          else if (run.status === "succeeded") succeeded += 1;
          else queued += 1;
        } catch {
          failed += 1;
        }
      }
      const updatedTasks = await listScheduledTasks(userId);
      if (currentUserIdRef.current === userId) {
        setTasks(updatedTasks);
        const parts: string[] = [];
        if (queued > 0) parts.push(`${queued} queued`);
        if (succeeded > 0) parts.push(`${succeeded} succeeded`);
        if (failed > 0) parts.push(`${failed} failed`);
        showToast(
          `Retried ${failedTasks.length} failed task${failedTasks.length === 1 ? "" : "s"}${
            parts.length > 0 ? ` (${parts.join(", ")})` : ""
          }`
        );
      }
    } finally {
      if (currentUserIdRef.current === userId) setIsRetryingFailed(false);
    }
  };

  // Delete task confirmation
  const confirmDeleteTask = async () => {
    if (!taskPendingDelete) return;
    const userId = currentUserId;
    if (!userId) {
      showToast("Sign in to manage scheduled tasks.");
      return;
    }
    const targetId = taskPendingDelete.id;
    setIsDeleting(true);
    try {
      await deleteScheduledTask(userId, targetId);
      if (currentUserIdRef.current !== userId) return;
      setTasks((prev) => prev.filter((task) => task.id !== targetId));
      if (selectedTaskId === targetId) {
        const remaining = tasks.filter((t) => t.id !== targetId);
        setSelectedTaskId(remaining.length > 0 ? remaining[0].id : null);
      }
      setTaskPendingDelete(null);
      showToast("Task removed from schedule");
    } catch (error) {
      if (currentUserIdRef.current === userId) {
        showToast(error instanceof Error ? error.message : "Could not remove this task.");
      }
    } finally {
      if (currentUserIdRef.current === userId) setIsDeleting(false);
    }
  };

  // Trigger manual run
  const handleRunTask = async (task: ScheduledTask, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const userId = currentUserId;
    if (!userId) {
      showToast("Sign in to run scheduled tasks.");
      return;
    }
    setExecutingTask(task);
    setIsExecuting(true);
    setExecutionOutput("");
    setExecutionRunRecord(null);

    try {
      const providerConfig = scheduledTaskProviderConfig(task, userId);
      const effectiveKey = task.apiKey || providerConfig.headers["x-provider-key"];
      const effectiveBaseUrl = providerConfig.headers["x-provider-base-url"];
      // Account-backed keys are intentionally never returned to the browser. Let the API
      // resolve those from the credential vault instead of treating an empty header as missing.
      const run = await runScheduledTask(userId, task.id, effectiveKey, effectiveBaseUrl);
      if (currentUserIdRef.current !== userId) return;
      setIsExecuting(false);
      setExecutionRunRecord(run);
      setExecutionOutput(scheduledRunMessage(run));
      const updatedTasks = await listScheduledTasks(userId);
      if (currentUserIdRef.current !== userId) return;
      setTasks(updatedTasks);
      setTasksOwnerId(userId);
      setSelectedTaskId(task.id);
      void fetchTaskRuns(userId, task.id);
    } catch (error) {
      if (currentUserIdRef.current !== userId) return;
      setIsExecuting(false);
      const errMsg = error instanceof Error ? error.message : "Scheduled task execution failed.";
      setExecutionOutput(errMsg);
    }
  };

  if (!isOpen) return null;
  if (authLoading || tasksOwnerId !== currentUserId) {
    return (
      <div role="region" aria-label="Scheduled tasks" aria-busy="true">
        Loading scheduled tasks…
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Scheduled tasks"
      className={
        isEmbedded
          ? "relative flex-1 w-full h-full min-w-0 min-h-0 flex font-sans select-none overflow-hidden text-neutral-900 bg-white"
          : "fixed inset-0 z-50 bg-white flex font-sans select-none overflow-hidden text-neutral-900 animate-in fade-in duration-150"
      }
    >
      {/* Toast notification banner */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="absolute top-4 left-1/2 -translate-x-1/2 z-[80] bg-neutral-900/95 backdrop-blur-md text-white text-[11px] font-medium px-4 py-2 rounded-full shadow-lg flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-200"
        >
          <CheckCircle2 size={13} className="text-white shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* LEFT SIDEBAR: "Scheduled" - compact 2nd sidebar alongside main navbar */}
      <aside
        aria-label="Scheduled tasks sidebar"
        className={`${selectedTaskId || mobileShowTemplates ? "hidden md:flex" : "flex"} w-full md:w-60 shrink-0 border-r border-neutral-200/60 bg-neutral-50/50 flex-col h-full select-none`}
      >
        {/* Header row: "Scheduled Tasks" title + Count + Search icon */}
        <div
          className={`h-13 px-3 ${isEmbedded ? "pl-11" : ""} flex items-center justify-between border-b-0 shrink-0`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {openedFromChat && !isEmbedded && (
              <button
                type="button"
                onClick={onClose}
                title="Back to chat"
                aria-label="Back to chat"
                className="w-7 h-7 -ml-1 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer shrink-0 border-0"
              >
                <ArrowLeft size={14} strokeWidth={1.75} />
              </button>
            )}
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="text-[13px] font-medium text-neutral-900 tracking-tight max-lg:whitespace-normal max-lg:break-words lg:truncate">
                Scheduled Tasks
              </h1>
              {tasks.length > 0 && (
                <span className="text-[11px] font-normal text-neutral-400 shrink-0 tabular-nums">
                  {tasks.length}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setIsSearchOpen((prev) => !prev);
                if (isSearchOpen) setSearchQuery("");
              }}
              title="Search scheduled tasks"
              aria-label="Search scheduled tasks"
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer border-0 ${
                isSearchOpen || searchQuery
                  ? "bg-neutral-200/80 text-neutral-900"
                  : "text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/60"
              }`}
            >
              <Search size={14} strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={handleOpenNewTask}
              title="Create new task"
              aria-label="Create new task"
              className="w-7 h-7 rounded-full bg-neutral-900 text-white hover:bg-neutral-800 flex items-center justify-center transition-colors cursor-pointer border-0"
            >
              <Plus size={14} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Expandable search bar */}
        {isSearchOpen && (
          <div className="px-3 pt-2 pb-1.5 animate-in fade-in duration-150">
            <div className="relative flex items-center bg-neutral-100 rounded-full px-2.5 py-1 border-0">
              <Search size={12} className="text-neutral-400 shrink-0 mr-1.5" />
              <input
                ref={searchInputRef}
                type="text"
                autoComplete="off"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks..."
                className="w-full bg-transparent text-[11px] text-neutral-900 placeholder:text-neutral-400 outline-none border-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="w-4 h-4 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-700 cursor-pointer border-0"
                >
                  <X size={10} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Upcoming Section Header with Filter Icon & Reset */}
        <div className="px-3 pt-2.5 pb-1 flex items-center justify-between shrink-0 relative">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">
              Tasks <span className="tabular-nums">({filteredTasks.length})</span>
            </span>
            {(searchQuery || filterMode !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setFilterMode("all");
                }}
                className="px-2 py-0.5 rounded-full text-[10px] font-medium text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer border-0"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            {failedTasks.length > 0 && (
              <button
                type="button"
                data-testid="scheduled-retry-failed"
                disabled={isRetryingFailed}
                onClick={() => void handleRetryFailed()}
                title={`Retry ${failedTasks.length} failed task${failedTasks.length === 1 ? "" : "s"}`}
                className="h-6 px-2 rounded-full text-[10px] font-medium tabular-nums text-rose-700 bg-rose-50 hover:bg-rose-100 transition-colors cursor-pointer border-0 disabled:opacity-50"
              >
                {isRetryingFailed ? "Retrying..." : `Retry Failed (${failedTasks.length})`}
              </button>
            )}
            {tasks.length > 0 && (
              <button
                type="button"
                data-testid="scheduled-bulk-toggle-active"
                disabled={isBulkToggling}
                onClick={() => void handleBulkSetActive(!tasks.some((t) => t.isActive))}
                title={tasks.some((t) => t.isActive) ? "Pause all tasks" : "Resume all tasks"}
                className="h-6 px-2 rounded-full text-[10px] font-medium text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer border-0 disabled:opacity-50"
              >
                {isBulkToggling
                  ? "..."
                  : tasks.some((t) => t.isActive)
                    ? "Pause All"
                    : "Resume All"}
              </button>
            )}
            <div className="relative" ref={filterMenuRef}>
              <button
                type="button"
                onClick={() => setIsFilterMenuOpen((v) => !v)}
                title="Filter tasks"
                aria-label="Filter tasks"
                className={`h-6 px-2 rounded-full flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer border-0 ${
                  filterMode !== "all"
                    ? "text-neutral-900 bg-neutral-200/80 font-semibold"
                    : "text-neutral-500 hover:text-neutral-800 hover:bg-neutral-200/60"
                }`}
              >
                <SlidersHorizontal size={11} strokeWidth={1.75} />
                {filterMode !== "all" && (
                  <span className="capitalize">
                    {filterMode === "workflow" ? "Workflow" : filterMode}
                  </span>
                )}
              </button>

              {/* Filter Menu Popover */}
              {isFilterMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-40 bg-white rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.12)] border-0 p-1.5 z-30 text-[11px]">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "active", label: "Active" },
                      { id: "paused", label: "Paused" },
                      { id: "workflow", label: "Workflow-bound" },
                      { id: "failed", label: "Failed" },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      data-testid={`scheduled-filter-${mode.id}`}
                      onClick={() => {
                        setFilterMode(mode.id);
                        setIsFilterMenuOpen(false);
                      }}
                      className={`w-full px-2.5 py-1.5 text-left rounded-lg flex items-center justify-between transition-colors cursor-pointer border-0 ${
                        filterMode === mode.id
                          ? "bg-neutral-100 font-semibold text-neutral-950"
                          : "text-neutral-600 hover:bg-neutral-50 hover:text-neutral-950"
                      }`}
                    >
                      <span>{mode.label}</span>
                      {filterMode === mode.id && <Check size={11} className="text-neutral-900" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Tasks List */}
        <div className="flex-1 overflow-y-auto px-2 py-1 cool-scrollbar space-y-0.5">
          {/* Mobile shortcut to browse templates */}
          <button
            type="button"
            onClick={() => setMobileShowTemplates(true)}
            className="md:hidden w-full mb-2 px-3 py-2 text-[11px] font-medium text-neutral-700 bg-neutral-100 rounded-full border-0 flex items-center justify-center gap-1.5 hover:bg-neutral-200/60 transition-colors cursor-pointer"
          >
            <Clock size={12} />
            <span>Browse task templates</span>
          </button>

          {isLoadingTasks ? (
            <div className="p-4 text-center text-[11px] text-neutral-400">
              Loading scheduled tasks...
            </div>
          ) : filteredTasks.length === 0 ? (
            <div className="p-6 text-center">
              <div className="flex items-center justify-center mx-auto mb-2 text-neutral-900">
                <Clock size={20} strokeWidth={1.75} />
              </div>
              <p className="text-[12px] font-medium text-neutral-900">
                {searchQuery ? "No matching tasks found" : "No scheduled tasks yet"}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">
                {searchQuery
                  ? "Try a different search term."
                  : "Click + above to create your first task."}
              </p>
            </div>
          ) : (
            filteredTasks.map((task) => {
              const isSelected = selectedTaskId === task.id;
              return (
                <div
                  key={task.id}
                  onClick={() => {
                    setSelectedTaskId(task.id);
                    setMobileShowTemplates(false);
                  }}
                  className={`group relative rounded-xl px-2.5 py-2 transition-colors duration-150 cursor-pointer border-0 ${
                    isSelected
                      ? "bg-neutral-200/70 text-neutral-950 font-normal"
                      : "hover:bg-neutral-100 text-neutral-700"
                  }`}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      setSelectedTaskId(task.id);
                      setMobileShowTemplates(false);
                    }
                  }}
                  aria-label={`View scheduled task ${task.title}`}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {/* Transparent icon */}
                      <span className="text-[13px] shrink-0 select-none">{task.icon}</span>

                      {/* Title & Frequency */}
                      <div className="min-w-0 flex-1">
                        <span
                          className={`block max-lg:break-words max-lg:[overflow-wrap:anywhere] lg:truncate text-[12px] leading-tight ${
                            isSelected
                              ? "font-medium text-neutral-950"
                              : "font-normal text-neutral-800"
                          }`}
                        >
                          {task.title}
                        </span>
                        {task.customWorkflowId && (
                          <span className="mt-0.5 inline-block truncate max-w-full rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                            Workflow:{" "}
                            {customWorkflows.find((w) => w.id === task.customWorkflowId)?.name ??
                              "Bound"}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Subtle Action Buttons on Hover */}
                    <div
                      className={`hidden md:flex items-center gap-0.5 shrink-0 ${
                        isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                      } transition-opacity`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={(e) => handleRunTask(task, e)}
                        title="Run now"
                        aria-label={`Run ${task.title} now`}
                        className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-neutral-200/70 text-neutral-500 hover:text-neutral-900 transition-colors border-0"
                      >
                        <Play size={10} className="fill-current" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleToggleTaskActive(task.id, e)}
                        title={task.isActive ? "Pause task" : "Resume task"}
                        aria-label={task.isActive ? `Pause ${task.title}` : `Resume ${task.title}`}
                        className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-neutral-200/70 text-neutral-500 hover:text-neutral-900 transition-colors border-0"
                      >
                        {task.isActive ? <Pause size={10} /> : <Play size={10} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditTask(task)}
                        title="Edit task"
                        aria-label={`Edit ${task.title}`}
                        className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-neutral-200/70 text-neutral-500 hover:text-neutral-900 transition-colors border-0"
                      >
                        <Pencil size={10} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setTaskPendingDelete(task)}
                        title="Delete task"
                        aria-label={`Delete ${task.title}`}
                        className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-neutral-200/70 text-neutral-500 hover:text-neutral-900 transition-colors border-0"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>

                  {/* Subtitle / Next schedule */}
                  <div className="mt-0.5 pl-5 flex items-center gap-1.5 text-[11px] text-neutral-500">
                    <span
                      title={task.isActive ? "Schedule active" : "Schedule paused"}
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        task.isActive
                          ? "bg-emerald-500 shadow-[0_0_5px_rgba(16,185,129,0.5)] animate-pulse"
                          : "bg-neutral-300"
                      }`}
                    />
                    <span className="capitalize">{task.frequency}</span>
                    <span>·</span>
                    <span className="truncate tabular-nums">{task.time}</span>
                    {!task.isActive && (
                      <>
                        <span>·</span>
                        <span className="text-neutral-400 font-medium">Paused</span>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT MAIN CANVAS */}
      <main
        aria-label="Schedule main canvas"
        className={`${!selectedTaskId && !mobileShowTemplates ? "hidden md:flex" : "flex"} flex-1 min-w-0 h-full flex-col bg-white relative overflow-y-auto cool-scrollbar`}
      >
        {/* Top Header Bar */}
        <div className="w-full h-13 pl-15 pr-4 sm:pl-[104px] sm:pr-5 md:px-5 lg:px-8 flex items-center justify-between border-b border-neutral-100 shrink-0 bg-white">
          {selectedTask ? (
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedTaskId(null)}
                title="Back to task list"
                aria-label="Back to task list"
                className="md:hidden -ml-1 mr-0.5 w-7 h-7 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0 border-0"
              >
                <ArrowLeft size={15} strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() => setSelectedTaskId(null)}
                className="text-[11px] font-normal text-neutral-500 hover:text-neutral-900 transition-colors cursor-pointer shrink-0 border-0"
              >
                Scheduled Tasks
              </button>
              <ChevronRight size={12} className="text-neutral-400 shrink-0" />
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[13px] select-none shrink-0">{selectedTask.icon}</span>
                <span className="max-lg:max-w-[min(42vw,320px)] max-lg:whitespace-normal max-lg:break-words max-lg:[overflow-wrap:anywhere] text-[12px] font-medium text-neutral-900 lg:truncate lg:max-w-[320px]">
                  {selectedTask.title}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileShowTemplates(false)}
                title="Back to task list"
                aria-label="Back to task list"
                className="md:hidden -ml-1 mr-0.5 w-7 h-7 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0 border-0"
              >
                <ArrowLeft size={15} strokeWidth={2} />
              </button>
              <span className="text-[11px] font-normal text-neutral-500">Scheduled Tasks</span>
              <ChevronRight size={12} className="text-neutral-400 shrink-0" />
              <span className="text-[12px] font-medium text-neutral-900 truncate">
                Browse Templates
              </span>
            </div>
          )}

          {/* Top-Right Action buttons when a task is selected */}
          {selectedTask && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleRunTask(selectedTask)}
                disabled={isExecuting && executingTask?.id === selectedTask.id}
                className="h-8 px-3.5 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 border-0 shadow-none shrink-0"
              >
                {isExecuting && executingTask?.id === selectedTask.id ? (
                  <RotateCw size={11} className="animate-spin" />
                ) : (
                  <Play size={10} className="fill-current" />
                )}
                <span>Run Now</span>
              </button>

              {/* More options dropdown: Pause/Resume, Edit, Delete */}
              <div className="relative" ref={actionsMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsActionsMenuOpen((v) => !v)}
                  title="Task options"
                  aria-label="Task options"
                  className={`w-8 h-8 rounded-full bg-neutral-100 flex items-center justify-center transition-colors cursor-pointer border-0 ${
                    isActionsMenuOpen
                      ? "bg-neutral-200 text-neutral-900"
                      : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60"
                  }`}
                >
                  <MoreHorizontal size={14} strokeWidth={1.75} />
                </button>

                {isActionsMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-40 bg-white rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.12)] border-0 p-1.5 z-30 text-[11px] animate-in fade-in duration-100">
                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        void handleToggleTaskActive(selectedTask.id);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left flex items-center gap-2 text-neutral-700 hover:bg-neutral-50 hover:text-neutral-950 transition-colors cursor-pointer border-0"
                    >
                      {selectedTask.isActive ? (
                        <>
                          <Pause size={12} className="text-neutral-500" />
                          <span>Pause Task</span>
                        </>
                      ) : (
                        <>
                          <Play size={12} className="text-neutral-500" />
                          <span>Resume Task</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        handleEditTask(selectedTask);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left flex items-center gap-2 text-neutral-700 hover:bg-neutral-50 hover:text-neutral-950 transition-colors cursor-pointer border-0"
                    >
                      <Pencil size={12} className="text-neutral-500" />
                      <span>Edit Task</span>
                    </button>

                    <button
                      type="button"
                      data-testid="duplicate-scheduled-task"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        void handleDuplicateTask(selectedTask);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left flex items-center gap-2 text-neutral-700 hover:bg-neutral-50 hover:text-neutral-950 transition-colors cursor-pointer border-0"
                    >
                      <Copy size={12} className="text-neutral-500" />
                      <span>Duplicate Task</span>
                    </button>

                    <div className="my-1 border-t border-neutral-100" />

                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        setTaskPendingDelete(selectedTask);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left flex items-center gap-2 text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 transition-colors cursor-pointer border-0"
                    >
                      <Trash2 size={12} className="text-neutral-500" />
                      <span>Delete Task</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Dynamic Canvas View: Selected Task Dashboard OR Template Catalog */}
        {selectedTask ? (
          /* ========================================================
             TASK DETAIL DASHBOARD - FLUID FULL-CANVAS RESPONSIVE
             ======================================================== */
          <div className="w-full px-5 lg:px-8 pb-8 flex flex-col gap-5 animate-in fade-in duration-200">
            {/* Task Hero Header */}
            <div className="group pt-4 pb-2">
              <div className="flex items-start sm:items-center gap-3">
                <span className="text-2xl select-none leading-none shrink-0 pt-0.5 sm:pt-0">
                  {selectedTask.icon}
                </span>

                <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="max-lg:break-words max-lg:[overflow-wrap:anywhere] font-serif text-xl sm:text-2xl font-normal text-neutral-900 tracking-tight leading-tight lg:truncate">
                      {selectedTask.title}
                    </h2>
                    <button
                      type="button"
                      onClick={() => handleEditTask(selectedTask)}
                      title="Edit task"
                      className="opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity p-1 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-700 cursor-pointer border-0"
                    >
                      <Pencil size={12} strokeWidth={1.75} />
                    </button>
                  </div>

                  {/* Active Status Badge & Next Run */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                        selectedTask.isActive
                          ? "bg-emerald-50/80 border-emerald-200/60 text-emerald-800"
                          : "bg-neutral-100 border-neutral-200/60 text-neutral-600"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          selectedTask.isActive
                            ? "bg-emerald-500 shadow-[0_0_5px_rgba(16,185,129,0.6)] animate-pulse"
                            : "bg-neutral-400"
                        }`}
                      />
                      <span>{selectedTask.isActive ? "Active Schedule" : "Schedule Paused"}</span>
                    </span>

                    {selectedTask.nextRun && (
                      <span className="text-[11px] text-neutral-500 tabular-nums">
                        Next: {selectedTask.nextRun}
                      </span>
                    )}
                    {selectedTask.customWorkflowId && (
                      <span
                        data-testid="scheduled-task-workflow-badge"
                        className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-700"
                      >
                        Workflow:{" "}
                        {customWorkflows.find((w) => w.id === selectedTask.customWorkflowId)
                          ?.name ?? selectedTask.customWorkflowId}
                        {selectedTask.customWorkflowTarget
                          ? ` · ${selectedTask.customWorkflowTarget}`
                          : ""}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 4 Stat Cards: Clean, flat, seamlessly into the screen */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 py-1">
              {/* Schedule Card */}
              <div className="rounded-2xl border border-neutral-200/60 bg-neutral-50/40 p-3.5 flex flex-col justify-between shadow-2xs hover:bg-neutral-50/80 transition-colors">
                <div className="flex items-center justify-between text-neutral-400 mb-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    Schedule
                  </span>
                  <Calendar size={13} strokeWidth={1.75} className="text-neutral-500 shrink-0" />
                </div>
                <div>
                  <div className="text-[13px] font-medium text-neutral-900 capitalize leading-snug">
                    {selectedTask.frequency}
                  </div>
                  <div className="text-[11px] text-neutral-500 mt-0.5 truncate tabular-nums">
                    {selectedTask.time} ({selectedTask.dayOfWeek || "Daily"})
                  </div>
                </div>
              </div>

              {/* Model Card */}
              <div className="rounded-2xl border border-neutral-200/60 bg-neutral-50/40 p-3.5 flex flex-col justify-between shadow-2xs hover:bg-neutral-50/80 transition-colors">
                <div className="flex items-center justify-between text-neutral-400 mb-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    Model
                  </span>
                  <CreatorLogo
                    creator={resolveModelCreator(selectedTask.model || "gpt-6-astra")}
                    size={14}
                  />
                </div>
                <div>
                  <div className="text-[13px] font-medium text-neutral-900 truncate leading-snug">
                    {scheduledModelName(selectedTask.model || "gpt-6-astra")}
                  </div>
                  <div className="text-[11px] text-neutral-500 mt-0.5">
                    Effort: {selectedTask.effort || "Medium"}
                  </div>
                </div>
              </div>

              {/* Delivery Card */}
              <div className="rounded-2xl border border-neutral-200/60 bg-neutral-50/40 p-3.5 flex flex-col justify-between shadow-2xs hover:bg-neutral-50/80 transition-colors">
                <div className="flex items-center justify-between text-neutral-400 mb-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    Delivery
                  </span>
                  <MessageSquarePlus
                    size={13}
                    strokeWidth={1.75}
                    className="text-neutral-500 shrink-0"
                  />
                </div>
                <div>
                  <div className="text-[13px] font-medium text-neutral-900 truncate leading-snug">
                    {selectedTask.startInNewChat ? "New Chat" : "Thread"}
                  </div>
                  <div className="text-[11px] text-neutral-500 mt-0.5 truncate">
                    {selectedTask.notifications || "All updates"}
                  </div>
                </div>
              </div>

              {/* Executions Card */}
              <div className="rounded-2xl border border-neutral-200/60 bg-neutral-50/40 p-3.5 flex flex-col justify-between shadow-2xs hover:bg-neutral-50/80 transition-colors">
                <div className="flex items-center justify-between text-neutral-400 mb-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    Activity
                  </span>
                  <Activity size={13} strokeWidth={1.75} className="text-neutral-500 shrink-0" />
                </div>
                <div>
                  <div className="text-[13px] font-medium text-neutral-900 leading-snug tabular-nums">
                    {runsForSelectedTask.length} execution
                    {runsForSelectedTask.length === 1 ? "" : "s"}
                  </div>
                  <div className="text-[11px] text-neutral-500 mt-0.5 truncate tabular-nums">
                    {selectedTask.lastRun ? `Last: ${selectedTask.lastRun}` : "Not run yet"}
                  </div>
                </div>
              </div>
            </div>

            {/* Split Content: Left = Prompt / Instructions (38%), Right = Execution History (62%) across full canvas */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 items-start w-full pt-1">
              {/* Left Column: Prompt & Instructions */}
              <div className="lg:col-span-5 flex flex-col gap-3 lg:pr-6">
                <div className="rounded-2xl border border-neutral-200/60 bg-neutral-50/40 p-4 shadow-2xs">
                  <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-neutral-200/50">
                    <h3 className="text-[12px] font-semibold text-neutral-900 tracking-tight">
                      Prompt & Instructions
                    </h3>
                    <button
                      type="button"
                      onClick={() => handleCopyText(selectedTask.prompt, selectedTask.id, "prompt")}
                      className="px-2.5 py-0.5 rounded-full text-neutral-600 hover:text-neutral-900 bg-white hover:bg-neutral-100 text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer border border-neutral-200/60 shadow-2xs"
                    >
                      {copiedPromptId === selectedTask.id ? (
                        <>
                          <Check size={11} className="text-neutral-900" />
                          <span className="text-neutral-900">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={11} />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="text-[12px] text-neutral-800 font-sans whitespace-pre-wrap leading-relaxed select-text pt-0.5">
                    {selectedTask.prompt}
                  </div>
                </div>
              </div>

              {/* Right Column: Execution History */}
              <div className="lg:col-span-7 flex flex-col gap-3 lg:pl-6 mt-6 lg:mt-0">
                <div className="p-1">
                  <div className="flex items-center justify-between mb-2.5 pb-1.5 border-b border-neutral-100">
                    <div className="flex items-center gap-2">
                      <History size={13} className="text-neutral-500" />
                      <h3 className="text-[12px] font-semibold text-neutral-900 tracking-tight">
                        Execution History
                      </h3>
                      <span className="text-[11px] font-normal text-neutral-400 tabular-nums">
                        ({runsForSelectedTask.length})
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {runsForSelectedTask.length > 0 && (
                        <>
                          <button
                            type="button"
                            data-testid="export-task-runs-md"
                            onClick={() => handleExportTaskRuns(selectedTask, "markdown")}
                            title="Export run history as Markdown"
                            className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[10.5px] font-medium text-neutral-600 hover:bg-neutral-200 hover:text-neutral-900 transition-colors cursor-pointer border-0"
                          >
                            <Download size={10} />
                            <span>MD</span>
                          </button>
                          <button
                            type="button"
                            data-testid="export-task-runs-json"
                            onClick={() => handleExportTaskRuns(selectedTask, "json")}
                            title="Export run history as JSON"
                            className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[10.5px] font-medium text-neutral-600 hover:bg-neutral-200 hover:text-neutral-900 transition-colors cursor-pointer border-0"
                          >
                            <Download size={10} />
                            <span>JSON</span>
                          </button>
                        </>
                      )}
                      <input
                        type="search"
                        autoComplete="off"
                        data-testid="scheduled-run-history-search"
                        aria-label="Search run history"
                        value={runHistorySearch}
                        onChange={(e) => setRunHistorySearch(e.target.value)}
                        placeholder="Search runs..."
                        className="h-6 w-28 rounded-full bg-neutral-100 px-2 text-[10.5px] text-neutral-800 placeholder:text-neutral-400 border-0 outline-none"
                      />
                      <select
                        aria-label="Filter run history by status"
                        data-testid="scheduled-run-history-status"
                        value={runHistoryStatusFilter}
                        onChange={(e) =>
                          setRunHistoryStatusFilter(e.target.value as typeof runHistoryStatusFilter)
                        }
                        className="h-6 rounded-full bg-neutral-100 px-2 text-[10.5px] text-neutral-700 border-0 outline-none cursor-pointer"
                      >
                        <option value="all">All</option>
                        <option value="succeeded">Succeeded</option>
                        <option value="failed">Failed</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          currentUserId && void fetchTaskRuns(currentUserId, selectedTask.id)
                        }
                        disabled={isLoadingRuns}
                        title="Refresh history"
                        className="p-1 rounded-full text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer border-0"
                      >
                        <RotateCw size={11} className={isLoadingRuns ? "animate-spin" : ""} />
                      </button>
                    </div>
                  </div>

                  {isLoadingRuns ? (
                    <div className="py-12 text-center text-[11px] text-neutral-400 flex flex-col items-center justify-center gap-2">
                      <RotateCw size={14} className="animate-spin text-neutral-500" />
                      <span>Loading history...</span>
                    </div>
                  ) : runsForSelectedTask.length === 0 ? (
                    <div className="py-10 text-center flex flex-col items-center justify-center gap-2">
                      <div className="flex items-center justify-center text-neutral-900 mb-0.5">
                        <History size={20} strokeWidth={1.75} />
                      </div>
                      <p className="text-[12px] font-medium text-neutral-900">
                        No executions recorded yet
                      </p>
                      <p className="text-[11px] text-neutral-400 max-w-xs">
                        Run this task manually with &quot;Run Now&quot; or wait for its scheduled
                        trigger.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleRunTask(selectedTask)}
                        className="mt-1 px-3.5 py-1.5 rounded-full bg-neutral-900 text-white text-[11px] font-medium hover:bg-neutral-800 transition-colors cursor-pointer border-0"
                      >
                        Run Task Now
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {runsForSelectedTask
                        .filter((run) => {
                          if (
                            runHistoryStatusFilter !== "all" &&
                            run.status !== runHistoryStatusFilter
                          ) {
                            return false;
                          }
                          const q = runHistorySearch.trim().toLowerCase();
                          if (q) {
                            const hay =
                              `${run.output ?? ""} ${run.error ?? ""} ${run.status}`.toLowerCase();
                            if (!hay.includes(q)) return false;
                          }
                          return true;
                        })
                        .map((run) => {
                          const isSuccess = run.status === "succeeded";
                          const isFailed = run.status === "failed";
                          const isRunning = run.status === "running" || run.status === "queued";
                          const durationSec =
                            run.startedAt && run.finishedAt
                              ? ((run.finishedAt - run.startedAt) / 1000).toFixed(1)
                              : null;

                          return (
                            <div
                              key={run.id}
                              className="p-3.5 rounded-2xl border border-neutral-200/60 bg-white hover:bg-neutral-50/50 transition-colors shadow-2xs"
                            >
                              {/* Run header */}
                              <div className="flex items-center justify-between flex-wrap gap-2 mb-1.5">
                                <div className="flex items-center gap-2">
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-800">
                                    {isSuccess && (
                                      <CheckCircle2 size={12} className="text-emerald-700" />
                                    )}
                                    {isFailed && (
                                      <AlertCircle size={12} className="text-rose-700" />
                                    )}
                                    {isRunning && (
                                      <RotateCw
                                        size={12}
                                        className="animate-spin text-neutral-800"
                                      />
                                    )}
                                    <span className="capitalize">{run.status}</span>
                                  </span>

                                  <span className="text-[11px] text-neutral-300">·</span>

                                  <span className="text-[11px] text-neutral-500 capitalize">
                                    {run.trigger} trigger
                                  </span>
                                </div>

                                <div className="text-[11px] text-neutral-500 flex items-center gap-1.5 tabular-nums">
                                  {durationSec && <span>Duration: {durationSec}s</span>}
                                  <span>·</span>
                                  <span>
                                    {new Date(run.createdAt).toLocaleString(undefined, {
                                      month: "short",
                                      day: "numeric",
                                      hour: "numeric",
                                      minute: "2-digit",
                                    })}
                                  </span>
                                </div>
                              </div>

                              {/* Run Output */}
                              {run.output && (
                                <div className="mt-2 pt-2 border-t border-neutral-100">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="text-[10px] font-medium text-neutral-400 uppercase tracking-wider">
                                      Model Response
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyText(run.output!, run.id, "output")}
                                      className="px-2 py-0.5 rounded-full text-[11px] text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors flex items-center gap-1 cursor-pointer border-0"
                                    >
                                      {copiedRunOutputId === run.id ? (
                                        <>
                                          <Check size={11} className="text-neutral-900" />
                                          <span className="text-neutral-900 font-medium">
                                            Copied
                                          </span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy size={11} />
                                          <span>Copy</span>
                                        </>
                                      )}
                                    </button>
                                  </div>

                                  <div className="text-[12px] text-neutral-800 select-text leading-relaxed">
                                    <AssistantResponse content={run.output} isStreaming={false} />
                                  </div>
                                </div>
                              )}

                              {run.error && (
                                <div className="mt-2 p-3 bg-neutral-100 rounded-xl text-[11px] text-neutral-800 font-mono flex items-center justify-between gap-3 border-0">
                                  <span className="flex-1">{run.error}</span>
                                  {run.error.includes("Customize → Providers") && (
                                    <button
                                      type="button"
                                      onClick={() => onNavigateToProviders()}
                                      className="px-3 py-1 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white text-[11px] font-medium transition-colors cursor-pointer shrink-0 flex items-center gap-1 border-0"
                                    >
                                      <KeyRound size={11} />
                                      <span>Check provider connection</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ========================================================
             TEMPLATE CATALOG / CREATE HERO
             ======================================================== */
          <div className="w-full max-w-[780px] px-6 mx-auto my-auto flex flex-col items-center py-10 animate-in fade-in duration-200">
            {/* 3D Glossy Clock Icon */}
            <div className="mb-3">
              <ClockIcon size={52} />
            </div>

            {/* Heading */}
            <h2 className="font-serif text-3xl md:text-4xl font-normal text-neutral-900 tracking-tight text-center">
              Automate with Scheduled Tasks
            </h2>

            {/* Subtitle */}
            <p className="text-[12px] text-neutral-500 text-center mt-1.5 mb-8 max-w-md leading-relaxed">
              Set up automated background schedules to research, monitor, summarize, and draft on
              your time.
            </p>

            {/* 6 High-Craft Cards in 2 columns */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 w-full">
              {DEFAULT_TASK_TEMPLATES.map((tmpl) => (
                <button
                  key={tmpl.id}
                  type="button"
                  onClick={() => handleOpenFromTemplate(tmpl)}
                  className="group relative rounded-2xl border border-neutral-200/60 bg-neutral-50/50 p-4 flex items-start gap-3 text-left transition-colors duration-150 cursor-pointer hover:bg-neutral-100/70 hover:border-neutral-300/80 shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-400"
                >
                  {/* Icon */}
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-xl transition-colors duration-150 group-hover:bg-neutral-50 shadow-2xs border border-neutral-200/40">
                    {tmpl.icon}
                  </span>

                  {/* Text Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <h3 className="max-lg:whitespace-normal max-lg:break-words text-[13px] font-medium text-neutral-900 tracking-tight group-hover:text-neutral-950 lg:truncate">
                        {tmpl.title}
                      </h3>
                      <span className="text-[10px] font-medium bg-neutral-200/70 text-neutral-700 px-2 py-0.5 rounded-full capitalize shrink-0 border-0">
                        {tmpl.suggestedFrequency}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-neutral-500 leading-snug mt-1 line-clamp-2 max-lg:line-clamp-none">
                      {tmpl.description}
                    </p>
                  </div>
                </button>
              ))}
            </div>

            <div className="mt-8">
              <button
                type="button"
                onClick={handleOpenNewTask}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white text-[11px] font-medium transition-colors cursor-pointer border-0"
              >
                <Plus size={13} strokeWidth={1.75} />
                <span>Create Custom Task from Scratch</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* ========================================================
          TASK CREATE / EDIT MODAL
          ======================================================== */}
      {isCreateModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsCreateModalOpen(false);
            }
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl border border-neutral-200/60 w-full max-w-[560px] max-h-[90vh] max-h-[calc(100dvh-2rem)] overflow-y-auto cool-scrollbar p-6 sm:p-7 animate-in zoom-in-95 duration-150 relative text-left flex flex-col">
            {/* Header: Title + Close Icon */}
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-serif text-xl sm:text-2xl font-normal text-neutral-900 tracking-tight">
                {editingTaskId ? "Edit scheduled task" : "Schedule a task"}
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                title="Close"
                aria-label="Close"
                className="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer -mr-1 border-0"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleSaveTask} className="flex flex-col">
              {/* Task Title & Icon selector row */}
              <div className="mb-3 flex items-center gap-2">
                <div className="relative" ref={iconPickerRef}>
                  <button
                    type="button"
                    onClick={() => setIsIconPickerOpen((prev) => !prev)}
                    title="Change task icon"
                    aria-label="Change task icon"
                    className="w-11 h-11 rounded-2xl border border-neutral-200/60 bg-neutral-50/70 hover:bg-neutral-100 flex items-center justify-center text-lg transition-colors cursor-pointer shrink-0"
                  >
                    <span>{modalIcon || "⏱️"}</span>
                  </button>
                  {isIconPickerOpen && (
                    <div className="absolute left-0 top-full mt-1.5 p-2 bg-white rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.12)] border border-neutral-200/60 z-50 flex items-center gap-1.5 animate-in fade-in zoom-in-95 duration-100">
                      {["⏱️", "☀️", "✉️", "📖", "🏷️", "🎵", "🎉", "💡", "🤖", "📊", "⚡", "🔍"].map(
                        (iconEmoji) => (
                          <button
                            key={iconEmoji}
                            type="button"
                            onClick={() => {
                              setModalIcon(iconEmoji);
                              setIsIconPickerOpen(false);
                            }}
                            className={`w-8 h-8 rounded-xl flex items-center justify-center text-base hover:bg-neutral-100 transition-colors cursor-pointer border-0 ${
                              modalIcon === iconEmoji ? "bg-neutral-100 font-bold" : ""
                            }`}
                          >
                            {iconEmoji}
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <input
                    type="text"
                    autoComplete="off"
                    value={modalTitle}
                    onChange={(e) => setModalTitle(e.target.value)}
                    placeholder="Task title (optional)"
                    className="w-full h-11 rounded-2xl border border-neutral-200/60 bg-neutral-50/70 focus:bg-white px-3.5 text-[13px] text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-1 focus:ring-neutral-400 transition-colors"
                  />
                </div>
              </div>

              {/* Instructions Textarea Box */}
              <div className="w-full">
                <textarea
                  ref={modalInputRef}
                  rows={4}
                  autoComplete="off"
                  value={modalPrompt}
                  onChange={(e) => setModalPrompt(e.target.value)}
                  placeholder={
                    modalCustomWorkflowId
                      ? "Optional notes (bound custom workflow will execute on schedule)..."
                      : "Instructions..."
                  }
                  className="w-full min-h-[130px] rounded-2xl border border-neutral-200/60 bg-neutral-50/70 focus:bg-white p-4 text-[13px] text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-1 focus:ring-neutral-400 leading-relaxed resize-none transition-colors"
                />
              </div>

              {/* Optional Bound Custom Multi-Step Workflow */}
              <div className="mt-3 rounded-2xl border border-neutral-200/60 bg-neutral-50/70 px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="scheduled-custom-workflow"
                    className="text-[12.5px] font-medium text-neutral-800"
                  >
                    Custom Workflow (optional)
                  </label>
                  <select
                    id="scheduled-custom-workflow"
                    data-testid="scheduled-custom-workflow-select"
                    value={modalCustomWorkflowId}
                    onChange={(e) => setModalCustomWorkflowId(e.target.value)}
                    className="max-w-[230px] rounded-full border border-neutral-200/60 bg-white px-3 py-1.5 text-[12px] text-neutral-800 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                  >
                    <option value="">None (run prompt with model)</option>
                    {customWorkflows.map((wf) => (
                      <option key={wf.id} value={wf.id}>
                        {wf.name} ({wf.steps.length} steps)
                      </option>
                    ))}
                  </select>
                </div>
                {modalCustomWorkflowId && (
                  <input
                    type="text"
                    data-testid="scheduled-custom-workflow-target"
                    value={modalCustomWorkflowTarget}
                    onChange={(e) => setModalCustomWorkflowTarget(e.target.value)}
                    placeholder="Workflow {{target}} input (e.g. repo name, topic, or ticker)"
                    className="w-full rounded-full border border-neutral-200/60 bg-white px-3.5 py-1.5 text-[12px] text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                  />
                )}
              </div>

              {/* Repeat & Time Container */}
              <div className="mt-4 rounded-2xl border border-neutral-200/60 bg-neutral-50/70 overflow-visible divide-y divide-neutral-200/50">
                {/* Row 1: Repeat */}
                <div className="relative px-4 sm:px-5 py-3 flex items-center justify-between">
                  <span className="text-[13px] font-normal text-neutral-800">Repeat</span>

                  <div className="relative" ref={repeatDropdownRef}>
                    <button
                      type="button"
                      onClick={() => {
                        setIsRepeatDropdownOpen((v) => !v);
                        setIsTimeDropdownOpen(false);
                      }}
                      className="text-[13px] text-neutral-700 hover:text-neutral-950 flex items-center gap-1.5 transition-colors cursor-pointer select-none font-normal border-0"
                    >
                      <span className="capitalize">
                        {modalFrequency === "daily"
                          ? "Daily"
                          : modalFrequency === "weekdays"
                            ? "Weekdays"
                            : modalFrequency === "weekly"
                              ? "Weekly"
                              : "Monthly"}
                      </span>
                      <ChevronDown
                        size={13}
                        className={`text-neutral-400 transition-transform duration-200 ${
                          isRepeatDropdownOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {/* Dropdown Menu */}
                    {isRepeatDropdownOpen && (
                      <div className="absolute right-0 top-full mt-2 w-48 sm:w-52 bg-white rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.12)] border-0 p-1.5 z-50 text-[11px] animate-in fade-in zoom-in-95 duration-100 origin-top-right">
                        {REPEAT_OPTIONS.map((opt) => {
                          const isSelected = modalFrequency === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                setModalFrequency(opt.value);
                                if (opt.value === "monthly") {
                                  const timezone = timezoneLabel;
                                  const day = new Intl.DateTimeFormat("en-US", {
                                    timeZone: timezone,
                                    day: "numeric",
                                  }).format(Date.now());
                                  setModalDayOfMonth(Number(day));
                                }
                                setIsRepeatDropdownOpen(false);
                              }}
                              className={`w-full px-3 py-1.5 text-left flex items-center justify-between rounded-xl transition-colors cursor-pointer text-[11px] border-0 ${
                                isSelected
                                  ? "bg-neutral-100 font-medium text-neutral-950"
                                  : "text-neutral-700 hover:bg-neutral-50"
                              }`}
                            >
                              <span>{opt.label}</span>
                              {isSelected && (
                                <Check
                                  size={12}
                                  strokeWidth={1.75}
                                  className="text-neutral-900 shrink-0"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Optional Weekly Day Selector */}
                {modalFrequency === "weekly" && (
                  <div className="relative px-4 sm:px-5 py-3 flex items-center justify-between bg-neutral-100/40">
                    <span className="text-[13px] text-neutral-600 font-normal">Day of week</span>
                    <div className="relative" ref={dayDropdownRef}>
                      <button
                        type="button"
                        aria-haspopup="listbox"
                        aria-expanded={isDayDropdownOpen}
                        onClick={() => {
                          setIsDayDropdownOpen((open) => !open);
                          setIsRepeatDropdownOpen(false);
                          setIsTimeDropdownOpen(false);
                        }}
                        className="text-[13px] text-neutral-700 hover:text-neutral-950 flex items-center gap-1.5 cursor-pointer font-normal border-0"
                      >
                        <span>Every {modalDay}</span>
                        <ChevronDown
                          size={13}
                          className={`text-neutral-400 transition-transform ${
                            isDayDropdownOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>
                      {isDayDropdownOpen && (
                        <div
                          role="listbox"
                          aria-label="Repeat day"
                          className="absolute right-0 top-full z-50 mt-1.5 max-h-60 w-48 overflow-y-auto rounded-2xl border-0 bg-white p-1.5 text-[11px] shadow-[0_14px_36px_rgba(15,23,42,0.12)] cool-scrollbar animate-in fade-in zoom-in-95 duration-100 origin-top-right"
                        >
                          {DAYS_OF_WEEK.map((day) => {
                            const isSelected = modalDay === day;
                            return (
                              <button
                                key={day}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => {
                                  setModalDay(day);
                                  setIsDayDropdownOpen(false);
                                }}
                                className={`flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-left transition-colors border-0 cursor-pointer text-[11px] ${
                                  isSelected
                                    ? "bg-neutral-100 font-medium text-neutral-950"
                                    : "text-neutral-700 hover:bg-neutral-50"
                                }`}
                              >
                                <span>Every {day}</span>
                                {isSelected && (
                                  <Check
                                    size={12}
                                    strokeWidth={1.75}
                                    className="shrink-0 text-neutral-900"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Optional Monthly Day Selector */}
                {modalFrequency === "monthly" && (
                  <div className="relative px-4 sm:px-5 py-3 flex items-center justify-between bg-neutral-100/40">
                    <span className="text-[13px] text-neutral-600 font-normal">Day of month</span>
                    <select
                      value={modalDayOfMonth}
                      onChange={(e) => setModalDayOfMonth(Number(e.target.value))}
                      className="rounded-full border-0 bg-white px-2.5 py-1 text-[11px] text-neutral-800 focus:outline-none cursor-pointer shadow-2xs"
                    >
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((dayNum) => (
                        <option key={dayNum} value={dayNum}>
                          Day {dayNum}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Row 2: Time */}
                <div className="relative px-4 sm:px-5 py-3 flex items-center justify-between">
                  <span className="text-[13px] font-normal text-neutral-800">Time</span>

                  <div className="relative" ref={timeDropdownRef}>
                    <button
                      type="button"
                      onClick={() => {
                        setIsTimeDropdownOpen((v) => !v);
                        setIsRepeatDropdownOpen(false);
                      }}
                      className="text-[13px] text-neutral-700 hover:text-neutral-950 flex items-center gap-1.5 transition-colors cursor-pointer select-none font-normal border-0"
                    >
                      <span className="flex items-center gap-1.5">
                        <span className="tabular-nums font-medium text-neutral-900">
                          {modalTime}
                        </span>
                        {friendlyTimezone && (
                          <span className="text-neutral-500 font-normal">({friendlyTimezone})</span>
                        )}
                      </span>
                      <ChevronDown
                        size={13}
                        className={`text-neutral-400 transition-transform duration-200 ${
                          isTimeDropdownOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {/* Time Dropdown Menu */}
                    {isTimeDropdownOpen && (
                      <div
                        ref={timeListRef}
                        className="absolute right-0 top-full mt-2 w-48 sm:w-52 bg-white rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.12)] border-0 p-1.5 z-50 text-[11px] max-h-60 overflow-y-auto cool-scrollbar animate-in fade-in zoom-in-95 duration-100 origin-top-right"
                      >
                        {TIME_OPTIONS.map((timeStr) => {
                          const isSelected = modalTime === timeStr;
                          return (
                            <button
                              key={timeStr}
                              ref={isSelected ? selectedTimeItemRef : null}
                              type="button"
                              onClick={() => {
                                setModalTime(timeStr);
                                setIsTimeDropdownOpen(false);
                              }}
                              className={`w-full px-3 py-1.5 text-left rounded-xl transition-colors cursor-pointer text-[11px] border-0 ${
                                isSelected
                                  ? "bg-neutral-100 font-medium text-neutral-950"
                                  : "text-neutral-700 hover:bg-neutral-50"
                              }`}
                            >
                              <span className="tabular-nums">{timeStr}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Advanced Accordion Toggle */}
              <div className="mt-4 mb-3 flex items-center">
                <button
                  type="button"
                  onClick={() => setIsAdvancedOpen((v) => !v)}
                  className="flex items-center gap-1 text-[12px] text-neutral-600 hover:text-neutral-900 transition-colors cursor-pointer select-none font-normal border-0"
                >
                  <span>Advanced</span>
                  {isAdvancedOpen ? (
                    <ChevronUp size={14} className="text-neutral-500" />
                  ) : (
                    <ChevronDown size={14} className="text-neutral-500" />
                  )}
                </button>
              </div>

              {/* Advanced Items Stack */}
              {isAdvancedOpen && (
                <div className="flex flex-col gap-2.5 animate-in fade-in duration-150">
                  {/* Item 1: Run on this computer */}
                  <div className="w-full rounded-2xl border border-neutral-200/60 bg-neutral-50/70 px-4 sm:px-5 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-normal text-neutral-800">
                      Run on this computer
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={runOnThisComputer}
                      onClick={() => setRunOnThisComputer((v) => !v)}
                      className={`w-10 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 border-0 ${
                        runOnThisComputer ? "bg-neutral-900" : "bg-neutral-200"
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white shadow-xs transition-transform absolute top-[2px] ${
                          runOnThisComputer ? "translate-x-[18px]" : "translate-x-[2px]"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Item 2: Notifications */}
                  <div className="relative w-full rounded-2xl border border-neutral-200/60 bg-neutral-50/70 px-4 sm:px-5 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-normal text-neutral-800">Notifications</span>

                    <div className="relative" ref={notificationsDropdownRef}>
                      <button
                        type="button"
                        onClick={() => {
                          setIsNotificationsDropdownOpen((v) => !v);
                          setIsModelDropdownOpen(false);
                          setIsEffortDropdownOpen(false);
                          setIsRepeatDropdownOpen(false);
                          setIsTimeDropdownOpen(false);
                        }}
                        className="text-[13px] text-neutral-700 hover:text-neutral-950 flex items-center gap-1.5 cursor-pointer font-normal select-none border-0"
                      >
                        <span>{notificationsMode}</span>
                        <ChevronDown
                          size={13}
                          className={`text-neutral-400 transition-transform duration-200 ${
                            isNotificationsDropdownOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {isNotificationsDropdownOpen && (
                        <div className="absolute right-0 top-full mt-2 w-48 bg-white rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.12)] border-0 p-1.5 z-50 text-[11px] animate-in fade-in zoom-in-95 duration-100 origin-top-right">
                          {(["Important updates", "Failed runs only"] as const).map((mode) => {
                            const isSelected = notificationsMode === mode;
                            return (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => {
                                  setNotificationsMode(mode);
                                  setIsNotificationsDropdownOpen(false);
                                }}
                                className={`w-full px-3 py-1.5 text-left flex items-center justify-between rounded-xl transition-colors cursor-pointer text-[11px] border-0 ${
                                  isSelected
                                    ? "bg-neutral-100 font-medium text-neutral-950"
                                    : "text-neutral-700 hover:bg-neutral-50"
                                }`}
                              >
                                <span>{mode}</span>
                                {isSelected && (
                                  <Check
                                    size={12}
                                    strokeWidth={1.75}
                                    className="text-neutral-900 shrink-0"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Item 3: Start each run in new chat */}
                  <div className="w-full rounded-2xl border border-neutral-200/60 bg-neutral-50/70 px-4 sm:px-5 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-normal text-neutral-800">
                      Start each run in new chat
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={startInNewChat}
                      onClick={() => setStartInNewChat((v) => !v)}
                      className={`w-10 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 border-0 ${
                        startInNewChat ? "bg-neutral-900" : "bg-neutral-200"
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white shadow-xs transition-transform absolute top-[2px] ${
                          startInNewChat ? "translate-x-[18px]" : "translate-x-[2px]"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Item 4: Model */}
                  <div className="relative w-full rounded-2xl border border-neutral-200/60 bg-neutral-50/70 px-4 sm:px-5 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-normal text-neutral-800">Model</span>

                    <div className="relative" ref={modelDropdownRef}>
                      <button
                        type="button"
                        onClick={() => {
                          setIsModelDropdownOpen((v) => !v);
                          setIsNotificationsDropdownOpen(false);
                          setIsEffortDropdownOpen(false);
                          setIsRepeatDropdownOpen(false);
                          setIsTimeDropdownOpen(false);
                        }}
                        className="text-[13px] text-neutral-700 hover:text-neutral-950 flex items-center gap-2 cursor-pointer font-normal select-none border-0"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <CreatorLogo creator={resolveModelCreator(selectedModel)} size={14} />
                          <span className="truncate max-w-[170px] sm:max-w-[220px]">
                            {scheduledModelName(selectedModel)}
                          </span>
                        </div>
                        <ChevronDown
                          size={13}
                          className={`text-neutral-400 transition-transform duration-200 ${
                            isModelDropdownOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {/* Model Popover Menu */}
                      {isModelDropdownOpen && (
                        <div className="absolute right-0 bottom-full mb-2 w-60 max-h-72 overflow-y-auto bg-white rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.12)] border-0 p-1.5 z-50 text-[11px] animate-in fade-in zoom-in-95 duration-100 origin-bottom-right cool-scrollbar">
                          <div className="px-3 pt-1 pb-1.5 text-[10px] font-medium text-neutral-400 select-none uppercase tracking-wider">
                            Available Models
                          </div>
                          {scheduledModelIds.map((modelId) => {
                            const isSelected = selectedModel === modelId;
                            return (
                              <button
                                key={modelId}
                                type="button"
                                onClick={() => {
                                  setIsModelDropdownOpen(false);
                                  setSelectedModel(modelId);
                                }}
                                className={`w-full px-3 py-1.5 text-left flex items-center justify-between rounded-xl transition-colors cursor-pointer text-[11px] border-0 ${
                                  isSelected
                                    ? "bg-neutral-100 font-medium text-neutral-950"
                                    : "text-neutral-700 hover:bg-neutral-50"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <CreatorLogo creator={resolveModelCreator(modelId)} size={14} />
                                  <span className="truncate">{scheduledModelName(modelId)}</span>
                                </div>
                                {isSelected && (
                                  <Check
                                    size={12}
                                    strokeWidth={1.75}
                                    className="text-neutral-900 shrink-0"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Item 5: Effort */}
                  <div className="relative w-full rounded-2xl border border-neutral-200/60 bg-neutral-50/70 px-4 sm:px-5 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-normal text-neutral-800">Effort</span>

                    <div className="relative" ref={effortDropdownRef}>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEffortDropdownOpen((v) => !v);
                          setIsNotificationsDropdownOpen(false);
                          setIsModelDropdownOpen(false);
                          setIsRepeatDropdownOpen(false);
                          setIsTimeDropdownOpen(false);
                        }}
                        className="text-[13px] text-neutral-700 hover:text-neutral-950 flex items-center gap-1.5 cursor-pointer font-normal select-none border-0"
                      >
                        <span>{selectedEffort}</span>
                        <ChevronDown
                          size={13}
                          className={`text-neutral-400 transition-transform duration-200 ${
                            isEffortDropdownOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {isEffortDropdownOpen && (
                        <div className="absolute right-0 bottom-full mb-2 w-44 bg-white rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.12)] border-0 p-1.5 z-50 text-[11px] animate-in fade-in zoom-in-95 duration-100 origin-bottom-right">
                          {(["Low", "Medium", "High"] as const).map((eff) => {
                            const isSelected = selectedEffort === eff;
                            return (
                              <button
                                key={eff}
                                type="button"
                                onClick={() => {
                                  setSelectedEffort(eff);
                                  setIsEffortDropdownOpen(false);
                                }}
                                className={`w-full px-3 py-1.5 text-left flex items-center justify-between rounded-xl transition-colors cursor-pointer text-[11px] border-0 ${
                                  isSelected
                                    ? "bg-neutral-100 font-medium text-neutral-950"
                                    : "text-neutral-700 hover:bg-neutral-50"
                                }`}
                              >
                                <span>{eff}</span>
                                {isSelected && (
                                  <Check
                                    size={12}
                                    strokeWidth={1.75}
                                    className="text-neutral-900 shrink-0"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Bottom Footer Row: Cancel + Create pills on right */}
              <div className="mt-6 sm:mt-7 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-full bg-neutral-100 hover:bg-neutral-200/70 text-[11px] font-medium text-neutral-700 transition-colors cursor-pointer border-0"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={(!modalPrompt.trim() && !modalCustomWorkflowId) || isSavingTask}
                  className={`px-5 py-2 rounded-full text-[11px] font-medium transition-colors border-0 ${
                    (modalPrompt.trim() || modalCustomWorkflowId) && !isSavingTask
                      ? "bg-neutral-900 hover:bg-neutral-800 text-white cursor-pointer active:scale-95"
                      : "bg-neutral-200 text-neutral-400 cursor-not-allowed"
                  }`}
                >
                  {isSavingTask ? "Creating…" : editingTaskId ? "Save" : "Create"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          EXECUTION MODAL / RESULT PREVIEW (High-Craft 10/10)
          ======================================================== */}
      {executingTask && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] bg-neutral-900/40 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isExecuting) {
              setExecutingTask(null);
            }
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl border border-neutral-200/60 w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-150 flex flex-col max-h-[85vh]">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-neutral-100 flex items-center justify-between shrink-0 bg-neutral-50/50">
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl bg-white shadow-2xs flex items-center justify-center text-lg shrink-0 border border-neutral-200/60">
                  {executingTask.icon}
                </span>
                <div>
                  <h3 className="text-[13px] font-semibold text-neutral-900 leading-tight">
                    {executingTask.title}
                  </h3>
                  <div className="flex items-center gap-2 mt-0.5 text-[11px] text-neutral-500">
                    <CreatorLogo
                      creator={resolveModelCreator(executingTask.model || "gpt-6-astra")}
                      size={12}
                    />
                    <span>{scheduledModelName(executingTask.model || "gpt-6-astra")}</span>
                    <span>•</span>
                    <span className="capitalize">{executingTask.frequency}</span>
                  </div>
                </div>
              </div>

              {!isExecuting && (
                <button
                  type="button"
                  onClick={() => setExecutingTask(null)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer border-0"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            {/* Modal Body */}
            <div className="p-6 flex-1 overflow-y-auto cool-scrollbar flex flex-col gap-4">
              {isExecuting ? (
                <div className="py-12 flex flex-col items-center justify-center gap-4 text-center">
                  <div className="w-10 h-10 rounded-full border-2 border-neutral-200 border-t-neutral-900 animate-spin" />
                  <div>
                    <h4 className="text-[13px] font-medium text-neutral-900">
                      Executing Task (<span className="tabular-nums">{executionTimerSeconds}s</span>
                      )
                    </h4>
                    <p className="text-[11px] text-neutral-500 mt-1 max-w-xs">
                      Running prompt and generating output in background...
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {/* Status metadata banner */}
                  <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-neutral-100/80 border border-neutral-200/50 text-neutral-800">
                    <div className="flex items-center gap-2">
                      {executionRunRecord?.status === "failed" || !executionRunRecord ? (
                        <>
                          <AlertCircle size={13} className="text-neutral-800" />
                          <span className="text-[11px] font-semibold text-neutral-900">
                            Execution Failed
                          </span>
                        </>
                      ) : executionRunRecord?.status === "queued" ||
                        executionRunRecord?.status === "running" ? (
                        <>
                          <Clock size={13} className="text-neutral-800" />
                          <span className="text-[11px] font-semibold text-neutral-900">
                            Still Running
                          </span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={13} className="text-neutral-800" />
                          <span className="text-[11px] font-semibold text-neutral-900">
                            Execution Completed
                          </span>
                        </>
                      )}
                      {executionRunRecord?.finishedAt && executionRunRecord?.startedAt && (
                        <span className="text-[11px] text-neutral-500 tabular-nums">
                          in{" "}
                          {(
                            (executionRunRecord.finishedAt - executionRunRecord.startedAt) /
                            1000
                          ).toFixed(1)}
                          s
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopyText(executionOutput, "executing-task", "output")}
                      className="px-2.5 py-1 rounded-full bg-white hover:bg-neutral-50 text-[11px] font-medium text-neutral-700 flex items-center gap-1.5 transition-colors cursor-pointer border border-neutral-200/60 shadow-2xs"
                    >
                      {copiedRunOutputId === "executing-task" ? (
                        <>
                          <Check size={11} className="text-neutral-900" />
                          <span className="text-neutral-900 font-medium">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={11} />
                          <span>Copy Output</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Rendered Output with markdown support */}
                  <div className="p-4 bg-neutral-50/70 rounded-2xl text-[12px] leading-relaxed shadow-none select-text border border-neutral-200/50 text-neutral-800">
                    <AssistantResponse content={executionOutput} isStreaming={false} />
                  </div>
                </>
              )}
            </div>

            {/* Modal Footer */}
            {!isExecuting && (
              <div className="px-6 py-3.5 border-t border-neutral-100 bg-neutral-50/50 flex items-center justify-between shrink-0">
                <span className="text-[11px] text-neutral-400">
                  {executionRunRecord?.status === "queued" ||
                  executionRunRecord?.status === "running"
                    ? "This run is still active. Its history will update when it finishes."
                    : executionRunRecord
                      ? "Result saved in task execution history."
                      : "No run was created. Fix the issue and try again."}
                </span>

                <div className="flex items-center gap-2">
                  {(executionRunRecord?.status === "failed" || !executionRunRecord) &&
                    executionOutput.includes("Customize → Providers") && (
                      <button
                        type="button"
                        onClick={() => {
                          setExecutingTask(null);
                          onNavigateToProviders();
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white text-[11px] font-medium transition-colors cursor-pointer border-0 flex items-center gap-1.5"
                      >
                        <KeyRound size={11} />
                        <span>Check provider connection</span>
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setExecutingTask(null)}
                    className="px-4 py-1.5 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white text-[11px] font-medium transition-colors cursor-pointer border-0"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================
          DELETE CONFIRMATION DIALOG
          ======================================================== */}
      {taskPendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[75] bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-neutral-200/60 w-full max-w-sm p-6 text-left flex flex-col gap-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-neutral-100 text-neutral-800 flex items-center justify-center shrink-0 border border-neutral-200/60">
                <Trash2 size={16} />
              </div>
              <div>
                <h4 className="font-serif text-base sm:text-lg font-normal text-neutral-900 tracking-tight">
                  Delete Scheduled Task?
                </h4>
                <p className="text-[11px] text-neutral-500 mt-0.5">This action cannot be undone.</p>
              </div>
            </div>

            <p className="text-[11.5px] text-neutral-600 leading-relaxed">
              Are you sure you want to remove &quot;{taskPendingDelete.title}&quot; from your
              schedule? All future scheduled executions will be cancelled.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTaskPendingDelete(null)}
                disabled={isDeleting}
                className="px-3.5 py-1.5 rounded-full bg-neutral-100 hover:bg-neutral-200/70 text-[11px] font-medium text-neutral-700 transition-colors cursor-pointer border-0"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteTask}
                disabled={isDeleting}
                className="px-4 py-1.5 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 border-0"
              >
                {isDeleting ? "Deleting..." : "Delete Task"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* First-Time Welcome Intro Modal */}
      <ScheduledIntroModal isOpen={isOpen && isIntroOpen} onClose={handleCloseIntro} />
    </div>
  );
};
