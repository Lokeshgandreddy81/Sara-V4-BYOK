import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import {
  Trash2,
  Loader2,
  AlertCircle,
  Check,
  Clock,
  Send,
  Search,
  ChevronDown,
  Bot,
  Plus,
} from "lucide-react";
import {
  getSkills,
  getDirectorySkills,
  getDirectoryCategories,
  uploadSkill,
  deleteSkill,
  addDirectorySkillToLibrary,
  getAdminQueue,
  rejectSkill,
  submitSkillForReview,
  createSkillFromJson,
  type SkillItem,
} from "../services/skillsApi";
import { extractPdfText } from "../../artifacts";
import {
  formatSkillDescription,
  formatSkillTitle,
  getSkillIcon,
  isBuiltinSkill,
  needsReview,
} from "../services/skillPresentation";

export interface CustomizeSkillsTabProps {
  subTab?: "Yours" | "Discover";
  onSubTabChange?: (tab: "Yours" | "Discover") => void;
  searchQuery?: string;
  onResetSearch?: () => void;
  onSkillsCountChange?: (yoursCount: number, discoverCount: number) => void;
  fileInputRef?: React.RefObject<HTMLInputElement | null>;
  selectedCategory?: string;
  onCategoryChange?: (category: string) => void;
  scopeFilter?: string;
  onScopeFilterChange?: (scope: string) => void;
  sortBy?: "popular" | "name" | "newest";
  onSortByChange?: (sort: "popular" | "name" | "newest") => void;
  onCategoriesLoaded?: (categories: Array<{ id: string; name: string }>) => void;
}

export const CustomizeSkillsTab: React.FC<CustomizeSkillsTabProps> = ({
  subTab = "Yours",
  onSubTabChange,
  searchQuery = "",
  onResetSearch,
  onSkillsCountChange,
  fileInputRef,
  selectedCategory: controlledSelectedCategory,
  onCategoryChange,
  scopeFilter = "all",
  sortBy = "popular",
  onCategoriesLoaded,
}) => {
  const { user } = useChatAuth();
  const userId = user?.uid;

  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [directorySkills, setDirectorySkills] = useState<SkillItem[]>([]);
  const [reviewQueue, setReviewQueue] = useState<SkillItem[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const currentUserIdRef = useRef(userId);
  currentUserIdRef.current = userId;
  const isCurrentUser = (requestUserId: string | undefined) =>
    currentUserIdRef.current === requestUserId;
  const [dataUserId, setDataUserId] = useState(userId);
  const hasCurrentUserData = dataUserId === userId;
  const visibleSkills = useMemo(
    () => (hasCurrentUserData ? skills : []),
    [hasCurrentUserData, skills]
  );
  const visibleDirectorySkills = useMemo(
    () => (hasCurrentUserData ? directorySkills : []),
    [hasCurrentUserData, directorySkills]
  );
  const visibleReviewQueue = useMemo(
    () => (hasCurrentUserData ? reviewQueue : []),
    [hasCurrentUserData, reviewQueue]
  );
  const visibleCategories = useMemo(
    () => (hasCurrentUserData ? categories : []),
    [hasCurrentUserData, categories]
  );
  const [internalSelectedCategory, setInternalSelectedCategory] = useState<string>("All");
  const selectedCategory = controlledSelectedCategory ?? internalSelectedCategory;
  const setSelectedCategory = (cat: string) => {
    setInternalSelectedCategory(cat);
    onCategoryChange?.(cat);
  };
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  const [showReviewQueue, setShowReviewQueue] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const visibleError = hasCurrentUserData ? error : null;
  const visibleUploadError = hasCurrentUserData ? uploadError : null;
  const visibleIsLoading = !hasCurrentUserData || isLoading;
  const visibleIsUploading = hasCurrentUserData && isUploading;

  const localFileInputRef = useRef<HTMLInputElement>(null);
  const activeFileInputRef = fileInputRef || localFileInputRef;
  const categoryDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDataUserId(userId);
    setSkills([]);
    setDirectorySkills([]);
    setReviewQueue([]);
    setCategories([]);
    setError(null);
    setUploadError(null);
    setIsUploading(false);
    setShowReviewQueue(false);
  }, [userId]);

  useEffect(() => {
    if (!hasCurrentUserData) {
      onSkillsCountChange?.(0, 0);
      onCategoriesLoaded?.([]);
    }
  }, [hasCurrentUserData, onCategoriesLoaded, onSkillsCountChange]);

  useEffect(() => {
    if (!isCategoryDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(e.target as Node)) {
        setIsCategoryDropdownOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    return () => window.removeEventListener("mousedown", handleClickOutside);
  }, [isCategoryDropdownOpen]);

  const fetchLibrary = useCallback(async () => {
    const requestUserId = userId;
    try {
      const data = await getSkills(undefined, requestUserId);
      if (currentUserIdRef.current !== requestUserId) return [];
      setSkills(data);
      setDataUserId(requestUserId);
      return data;
    } catch (err: unknown) {
      if (currentUserIdRef.current === requestUserId) {
        setError(err instanceof Error ? err.message : "Failed to load skills.");
      }
      return [];
    }
  }, [userId]);

  const fetchDirectory = useCallback(async () => {
    const requestUserId = userId;
    try {
      const [dirData, catData] = await Promise.all([
        getDirectorySkills(
          {
            category: selectedCategory !== "All" ? selectedCategory : undefined,
            q: searchQuery || undefined,
          },
          userId
        ),
        getDirectoryCategories(userId),
      ]);
      if (currentUserIdRef.current !== requestUserId) return [];
      setDirectorySkills(dirData);
      setCategories(catData);
      setDataUserId(requestUserId);
      onCategoriesLoaded?.(catData);
      return dirData;
    } catch {
      return [];
    }
  }, [onCategoriesLoaded, searchQuery, selectedCategory, userId]);

  const fetchReviewQueue = useCallback(async () => {
    const requestUserId = userId;
    try {
      const queue = await getAdminQueue(requestUserId);
      if (currentUserIdRef.current !== requestUserId) return;
      setReviewQueue(queue);
      setDataUserId(requestUserId);
    } catch {
      // ignore
    }
  }, [userId]);

  useEffect(() => {
    const requestUserId = userId;
    let cancelled = false;
    setIsLoading(true);
    Promise.all([fetchLibrary(), fetchDirectory(), fetchReviewQueue()])
      .then(([libData, dirData]) => {
        if (cancelled || currentUserIdRef.current !== requestUserId) return;
        onSkillsCountChange?.(libData.length, dirData.length);
      })
      .finally(() => {
        if (!cancelled && currentUserIdRef.current === requestUserId) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchDirectory, fetchLibrary, fetchReviewQueue, onSkillsCountChange, userId]);

  useEffect(() => {
    if (subTab === "Discover") {
      void fetchDirectory();
    }
  }, [fetchDirectory, subTab]);

  useEffect(() => {
    if (hasCurrentUserData)
      onSkillsCountChange?.(visibleSkills.length, visibleDirectorySkills.length);
  }, [
    hasCurrentUserData,
    visibleSkills.length,
    visibleDirectorySkills.length,
    onSkillsCountChange,
  ]);

  /** Lists a skill that was just imported, and opens it for the review. */
  const showImported = (created: SkillItem) => {
    setSkills((prev) => [
      created,
      ...prev.filter((s) => s.id !== created.id && s.name !== created.name),
    ]);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0]!;
    const requestUserId = userId;

    setIsUploading(true);
    setUploadError(null);
    try {
      const lowerName = file.name.toLowerCase();

      if (lowerName.endsWith(".zip")) {
        const created = await uploadSkill(file, "user", requestUserId);
        if (!isCurrentUser(requestUserId)) return;
        showImported(created);
      } else if (lowerName.endsWith(".pdf")) {
        // Direct PDF import
        const { content } = await extractPdfText(file);
        const cleanName =
          file.name
            .replace(/\.pdf$/i, "")
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, "-")
            .replace(/^-+|-+$/g, "") || "pdf-skill";
        const created = await createSkillFromJson(
          {
            name: cleanName,
            description: `Imported PDF knowledge base from ${file.name}`,
            skillMd: `---\nname: ${cleanName}\ndescription: Imported PDF knowledge base from ${file.name}\n---\n# ${file.name}\n\n${content}`,
            files: [],
            scope: "user",
          },
          requestUserId
        );
        if (!isCurrentUser(requestUserId)) return;
        showImported(created);
      } else if (lowerName.endsWith(".md") || lowerName.endsWith(".txt")) {
        // Direct Markdown / text file import
        const text = await file.text();
        const cleanName =
          file.name
            .replace(/\.[^/.]+$/, "")
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, "-")
            .replace(/^-+|-+$/g, "") || "custom-skill";
        const hasFrontmatter = text.trimStart().startsWith("---");
        const skillMd = hasFrontmatter
          ? text
          : `---\nname: ${cleanName}\ndescription: Imported skill from ${file.name}\n---\n${text}`;

        const created = await createSkillFromJson(
          {
            name: cleanName,
            description: `Imported skill from ${file.name}`,
            skillMd,
            files: [],
            scope: "user",
          },
          requestUserId
        );
        if (!isCurrentUser(requestUserId)) return;
        showImported(created);
      } else {
        throw new Error("Unsupported format. Please select a .zip, .md, or .pdf file.");
      }
      if (isCurrentUser(requestUserId)) {
        void fetchLibrary();
        void fetchDirectory();
      }
    } catch (err: unknown) {
      if (isCurrentUser(requestUserId)) {
        setUploadError(err instanceof Error ? err.message : "Failed to upload skill.");
      }
    } finally {
      if (isCurrentUser(requestUserId)) setIsUploading(false);
      if (activeFileInputRef.current) activeFileInputRef.current.value = "";
    }
  };

  const handleDelete = async (skillId: string) => {
    if (!confirm("Are you sure you want to delete this skill?")) return;
    const requestUserId = userId;
    try {
      await deleteSkill(skillId, requestUserId);
      if (!isCurrentUser(requestUserId)) return;
      setSkills((prev) => prev.filter((s) => s.id !== skillId));
    } catch (err: unknown) {
      if (isCurrentUser(requestUserId)) {
        alert(err instanceof Error ? err.message : "Failed to delete skill.");
      }
    }
  };

  const handleReviewed = (skill: SkillItem) => {
    if (!isCurrentUser(userId)) return;
    setSkills((prev) => prev.map((s) => (s.id === skill.id ? { ...s, ...skill } : s)));
    setReviewQueue((prev) => prev.filter((s) => s.id !== skill.id));
    void fetchLibrary();
    void fetchDirectory();
  };

  const handleReject = async (skillId: string) => {
    const reason = prompt("Enter rejection reason:");
    if (!reason || !reason.trim()) return;
    const requestUserId = userId;
    try {
      await rejectSkill(skillId, reason.trim(), requestUserId);
      if (!isCurrentUser(requestUserId)) return;
      setReviewQueue((prev) => prev.filter((s) => s.id !== skillId));
      void fetchLibrary();
    } catch (err: unknown) {
      if (isCurrentUser(requestUserId)) {
        alert(err instanceof Error ? err.message : "Failed to reject skill.");
      }
    }
  };

  const handleSubmitReview = async (skillId: string) => {
    const requestUserId = userId;
    try {
      const updated = await submitSkillForReview(skillId, undefined, requestUserId);
      if (!isCurrentUser(requestUserId)) return;
      setSkills((prev) => prev.map((s) => (s.id === skillId ? updated : s)));
      void fetchReviewQueue();
      alert("Skill submitted for administrator review.");
    } catch (err: unknown) {
      if (isCurrentUser(requestUserId)) {
        alert(err instanceof Error ? err.message : "Failed to submit for review.");
      }
    }
  };

  const libraryNames = useMemo(() => new Set(visibleSkills.map((s) => s.name)), [visibleSkills]);

  const filteredLibrary = useMemo(() => {
    let list = visibleSkills;
    if (selectedCategory !== "All") {
      const catLower = selectedCategory.toLowerCase();
      list = list.filter(
        (s) =>
          (s.categories && s.categories.some((c: string) => c.toLowerCase() === catLower)) ||
          s.name.toLowerCase().includes(catLower) ||
          s.description.toLowerCase().includes(catLower)
      );
    }
    if (scopeFilter !== "all") {
      list = list.filter((s) => {
        if (scopeFilter === "builtin") return isBuiltinSkill(s);
        return s.scope === scopeFilter;
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
      );
    }
    const sorted = [...list];
    if (sortBy === "name") {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === "newest") {
      sorted.sort((a, b) => b.version - a.version);
    }
    return sorted;
  }, [visibleSkills, selectedCategory, scopeFilter, searchQuery, sortBy]);

  const filteredDirectory = useMemo(() => {
    let list = visibleDirectorySkills;
    if (selectedCategory !== "All") {
      const catLower = selectedCategory.toLowerCase();
      list = list.filter(
        (s) =>
          (s.categories && s.categories.some((c: string) => c.toLowerCase() === catLower)) ||
          s.name.toLowerCase().includes(catLower) ||
          s.description.toLowerCase().includes(catLower)
      );
    }
    if (scopeFilter !== "all") {
      list = list.filter((s) => {
        if (scopeFilter === "builtin") return isBuiltinSkill(s);
        return s.scope === scopeFilter;
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
      );
    }
    const sorted = [...list];
    if (sortBy === "name") {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === "newest") {
      sorted.sort((a, b) => b.version - a.version);
    }
    return sorted;
  }, [visibleDirectorySkills, selectedCategory, scopeFilter, searchQuery, sortBy]);

  const getScopeBadge = (skillOrScope: SkillItem | string | { scope: string; name?: string }) => {
    if (typeof skillOrScope !== "string") {
      if (isBuiltinSkill(skillOrScope)) {
        return <span className="text-[11px] font-mono text-neutral-400">Built-in</span>;
      }
      return skillOrScope.scope === "org" ? (
        <span className="text-[11px] font-mono text-neutral-400">Org</span>
      ) : (
        <span className="text-[11px] font-mono text-neutral-400">Private</span>
      );
    }
    switch (skillOrScope) {
      case "builtin":
      case "directory":
        return <span className="text-[11px] font-mono text-neutral-400">Built-in</span>;
      case "org":
        return <span className="text-[11px] font-mono text-neutral-400">Org</span>;
      default:
        return <span className="text-[11px] font-mono text-neutral-400">Private</span>;
    }
  };

  return (
    <div className="mx-auto mt-4 flex w-full max-w-7xl flex-col gap-4 select-none">
      {/* Hidden file input for desktop skill uploads */}
      <input
        ref={activeFileInputRef}
        type="file"
        accept=".zip,.md,.pdf,.txt"
        className="hidden"
        onClick={(e) => {
          (e.target as HTMLInputElement).value = "";
        }}
        onChange={handleFileUpload}
      />

      {/* Uploading progress notification */}
      {visibleIsUploading && (
        <div className="flex items-center gap-2.5 p-3.5 bg-[var(--surface-raised,#fafafa)] rounded-2xl text-[11px] text-[var(--text-weak,#5c5c5c)] animate-in fade-in duration-150 border-0">
          <Loader2 size={14} className="animate-spin text-[var(--text-strong,#161616)]" />
          <span>Uploading and validating skill package...</span>
        </div>
      )}

      {/* Upload error banner */}
      {visibleUploadError && (
        <div className="flex items-center justify-between p-3.5 bg-[var(--surface-raised,#fafafa)] rounded-2xl text-[11px] text-[var(--text-strong,#161616)] animate-in fade-in duration-150 border-0">
          <div className="flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0 text-[var(--text-strong,#161616)]" />
            <span>{visibleUploadError}</span>
          </div>
          <button
            onClick={() => setUploadError(null)}
            className="text-[11px] font-medium text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] cursor-pointer ml-3 border-0 bg-transparent"
          >
            Dismiss
          </button>
        </div>
      )}

      {visibleError && (
        <div
          role="alert"
          className="flex items-center gap-2 p-3.5 bg-[var(--surface-raised,#fafafa)] rounded-2xl text-[11px] text-[var(--text-strong,#161616)] border-0"
        >
          <AlertCircle size={14} className="shrink-0 text-[var(--text-strong,#161616)]" />
          <span>{visibleError}</span>
        </div>
      )}

      {/* Admin review queue banner toggle if items exist */}
      {visibleReviewQueue.length > 0 && subTab === "Yours" && (
        <div className="flex items-center justify-between px-5 py-3 bg-[var(--surface-raised,#fafafa)] rounded-2xl border-0">
          <div className="flex items-center gap-2.5">
            <Clock size={14} className="text-[var(--text-weak,#5c5c5c)]" />
            <span className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
              {visibleReviewQueue.length}{" "}
              {visibleReviewQueue.length === 1 ? "skill awaits" : "skills await"} admin review
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowReviewQueue((prev) => !prev)}
            className="text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] cursor-pointer border-0 bg-transparent"
          >
            {showReviewQueue ? "Hide queue" : "Review submissions"}
          </button>
        </div>
      )}

      {/* Admin Review Queue List (when open) */}
      {showReviewQueue && visibleReviewQueue.length > 0 && subTab === "Yours" && (
        <div className="flex flex-col gap-2.5 pb-2">
          {visibleReviewQueue.map((item) => (
            <div
              key={item.id}
              className="p-4 rounded-2xl bg-[var(--surface-raised,#fafafa)] hover:bg-[var(--surface-inset,#ededed)] transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 group border-0"
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-medium text-[var(--text-strong,#161616)]">
                    {item.name}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--surface-inset,#ededed)] text-[var(--text-weak,#5c5c5c)] font-medium border-0">
                    Pending review
                  </span>
                  {getScopeBadge(item.scope)}
                  <span className="text-[11px] font-mono text-[var(--text-muted,#808080)]">
                    v{item.version}
                  </span>
                </div>
                <p className="text-[11.5px] text-[var(--text-muted,#808080)] line-clamp-2 leading-relaxed">
                  {formatSkillDescription(item.description)}
                </p>
                {item.author && (
                  <span className="text-[11px] text-[var(--text-muted,#808080)] block">
                    Submitted by {item.author}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleReject(item.id)}
                  className="h-7 px-3 rounded-full text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)] text-[11px] font-medium transition-colors cursor-pointer border-0 bg-transparent"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Main Grid: Discover View */}
      {subTab === "Discover" ? (
        <>
          {/* Header row: "For you" on left, Category dropdown on right */}
          <div className="flex items-center justify-between mt-3 mb-1 px-3">
            <h2 className="text-[13px] font-medium text-[var(--text-weak,#5c5c5c)]">
              {selectedCategory === "All" ? "Popular skills" : selectedCategory}
            </h2>

            <div className="relative" ref={categoryDropdownRef}>
              <button
                type="button"
                onClick={() => setIsCategoryDropdownOpen((prev) => !prev)}
                className="h-8 px-3 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-transparent hover:bg-[var(--surface-raised,#fafafa)] text-[var(--text-weak,#5c5c5c)] text-[11.5px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer select-none"
              >
                <span className="text-[var(--text-muted,#808080)] font-normal">Category:</span>
                <span className="font-medium text-[var(--text-strong,#161616)]">
                  {selectedCategory}
                </span>
                <ChevronDown
                  size={12}
                  className={`text-[var(--text-muted,#808080)] transition-transform duration-150 ${
                    isCategoryDropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {isCategoryDropdownOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-full mt-1.5 w-52 rounded-2xl bg-[var(--surface-base,#ffffff)] p-1.5 shadow-[0_14px_36px_rgba(0,0,0,0.22)] ring-1 ring-[var(--border-weak,rgba(0,0,0,0.1))] border-0 z-30 animate-in fade-in zoom-in-95 duration-100 text-[12px] text-[var(--text-weak,#5c5c5c)] select-none max-h-72 overflow-y-auto"
                >
                  {["All", ...visibleCategories.map((c) => c.name)].map((cat) => {
                    const isSelected = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setSelectedCategory(cat);
                          setIsCategoryDropdownOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors cursor-pointer border-0 ${
                          isSelected
                            ? "bg-[var(--surface-inset,#ededed)] text-[var(--text-strong,#161616)] font-medium"
                            : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                        }`}
                      >
                        <span>{cat === "All" ? "All categories" : cat}</span>
                        {isSelected && (
                          <Check
                            size={11}
                            className="text-[var(--text-strong,#161616)] shrink-0"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Live Count & Inline Reset (only shown when filtered) */}
          {(searchQuery || selectedCategory !== "All") && (
            <div className="flex items-center justify-between px-3 text-[11.5px] text-[var(--text-muted,#808080)] pb-1">
              <span className="tabular-nums">
                {filteredDirectory.length} of {visibleDirectorySkills.length} skills
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory("All");
                  onResetSearch?.();
                }}
                className="px-2.5 py-0.5 rounded-full text-[11.5px] font-medium text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)] transition-colors cursor-pointer border-0 bg-transparent"
              >
                Reset filters
              </button>
            </div>
          )}

          {filteredDirectory.length === 0 && !visibleIsLoading && (
            <div className="flex flex-col items-center justify-center p-12 text-center bg-[var(--surface-raised,#fafafa)] rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))]">
              <Search size={20} className="text-[var(--text-muted,#808080)] mb-2.5" />
              <h3 className="text-[13px] font-medium text-[var(--text-strong,#161616)]">
                {searchQuery
                  ? `No skills matching "${searchQuery}"`
                  : "No skills in this category yet"}
              </h3>
              <p className="mt-1 text-[11.5px] text-[var(--text-muted,#808080)]">
                Try selecting a different category or search for other skills.
              </p>
            </div>
          )}

          {/* 2-column boxless directory matching Plugins */}
          <div className="grid w-full grid-cols-1 gap-x-8 gap-y-1 md:grid-cols-2">
            {filteredDirectory.map((skill) => {
              const isAdded = libraryNames.has(skill.name);
              return (
                <section
                  key={skill.id}
                  className="group/skill w-full rounded-[12px] px-3 py-3 transition-colors hover:bg-[var(--surface-raised,#fafafa)] select-none"
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--text-weak,#5c5c5c)]">
                      {getSkillIcon(skill.name, 18)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium leading-5 text-[var(--text-strong,#161616)]">
                        {formatSkillTitle(skill.name)}
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[12.5px] leading-[18px] text-[var(--text-weak,#5c5c5c)]">
                        {formatSkillDescription(skill.description)}
                      </p>
                      <div className="mt-0.5 truncate text-[11.5px] leading-4 text-[var(--text-muted,#808080)]">
                        Skill · {isBuiltinSkill(skill) ? "Built-in" : skill.sourceLabel || "Community"}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-start self-start pt-0.5">
                      {isAdded ? (
                        <span className="inline-flex h-8 items-center rounded-[8px] px-2.5 text-[11.5px] font-medium text-[var(--text-muted,#808080)]">
                          Added
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const requestUserId = userId;
                            try {
                              const copy = await addDirectorySkillToLibrary(skill.id, requestUserId);
                              if (!isCurrentUser(requestUserId)) return;
                              setSkills((prev) => [copy, ...prev]);
                            } catch (err) {
                              if (isCurrentUser(requestUserId)) {
                                alert(err instanceof Error ? err.message : "Failed to add");
                              }
                            }
                          }}
                          aria-label={`Add ${formatSkillTitle(skill.name)}`}
                          title="Add to library"
                          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#ededed)] text-[var(--text-weak,#525252)] opacity-0 transition-opacity duration-150 group-hover/skill:opacity-100 focus-visible:opacity-100 hover:text-[var(--text-strong,#161616)] max-sm:opacity-100"
                        >
                          <Plus size={15} strokeWidth={1.85} />
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        </>
      ) : (
        /* Main Grid: Yours View */
        <>
          <div className="flex items-center justify-between mt-3 mb-1 px-3">
            <h2 className="text-[13px] font-medium text-[var(--text-weak,#5c5c5c)]">
              Your skills
            </h2>
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] tabular-nums text-[var(--text-muted,#808080)]">
                {filteredLibrary.length}
              </span>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onResetSearch?.()}
                  className="px-2.5 py-0.5 rounded-full text-[11.5px] font-medium text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)] transition-colors cursor-pointer border-0 bg-transparent"
                >
                  Reset search
                </button>
              )}
            </div>
          </div>

          {filteredLibrary.length === 0 && !visibleIsLoading && (
            <div className="flex flex-col items-center justify-center p-12 text-center bg-[var(--surface-raised,#fafafa)] rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))]">
              <div className="w-10 h-10 rounded-2xl bg-[var(--surface-inset,#ededed)] flex items-center justify-center text-[var(--text-weak,#5c5c5c)] mb-3 border-0">
                <Bot size={20} />
              </div>
              <h3 className="text-[14px] font-medium text-[var(--text-strong,#161616)]">
                {searchQuery
                  ? `No skills matching "${searchQuery}"`
                  : "No skills in your library yet"}
              </h3>
              <p className="mt-1 text-[12px] text-[var(--text-muted,#808080)] max-w-md">
                {searchQuery
                  ? "Try checking your spelling or clear your search query."
                  : "Explore the directory to discover skills for data analysis, code review, workflow automation, and custom tools."}
              </p>
              {!searchQuery && (
                <button
                  type="button"
                  onClick={() => onSubTabChange?.("Discover")}
                  className="mt-4 px-4 py-1.5 rounded-full bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)] text-[11.5px] font-medium hover:opacity-90 transition-opacity cursor-pointer border-0"
                >
                  Browse directory
                </button>
              )}
            </div>
          )}

          <div className="grid w-full grid-cols-1 gap-x-6 gap-y-1 md:grid-cols-2">
            {filteredLibrary.map((skill) => (
              <section
                key={skill.id}
                className="group/skill w-full rounded-[12px] px-3 py-2.5 transition-colors hover:bg-[var(--surface-raised,#fafafa)] select-none"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--text-weak,#5c5c5c)]">
                    {getSkillIcon(skill.name, 18)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate text-[14px] font-medium leading-5 text-[var(--text-strong,#161616)]">
                        {formatSkillTitle(skill.name)}
                      </span>
                      {getScopeBadge(skill)}
                      {skill.approvalStatus && skill.approvalStatus !== "approved" && (
                        <span className="shrink-0 rounded-full border-0 bg-[var(--surface-inset,#ededed)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-weak,#5c5c5c)]">
                          {needsReview(skill)
                            ? "Needs review"
                            : skill.approvalStatus === "pending_review"
                              ? "Pending"
                              : skill.approvalStatus === "rejected"
                                ? "Rejected"
                                : "Draft"}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[11.5px] leading-4 text-[var(--text-muted,#808080)]">
                      Skill ·{" "}
                      {isBuiltinSkill(skill)
                        ? "Built-in"
                        : skill.scope === "org"
                          ? "Organization"
                          : "Personal"}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {skill.scope !== "user" &&
                      !needsReview(skill) &&
                      (skill.approvalStatus === "draft" || skill.approvalStatus === "rejected") && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSubmitReview(skill.id);
                          }}
                          className="flex cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 py-1 text-[11.5px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
                        >
                          <Send size={10} /> Submit
                        </button>
                      )}
                    {!isBuiltinSkill(skill) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(skill.id);
                        }}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border-0 bg-transparent px-2.5 text-[11.5px] font-medium text-[var(--text-muted,#808080)] opacity-0 transition-opacity duration-150 group-hover/skill:opacity-100 hover:bg-[var(--surface-inset,#ededed)] hover:text-rose-500 max-sm:opacity-100"
                        title="Delete skill"
                      >
                        <Trash2 size={12} className="shrink-0" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>
              </section>
            ))}
          </div>
        </>
      )}

    </div>
  );
};
