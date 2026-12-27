# Brutal Audit: Coding Challenge Three-Pane Workspace

**Date:** 2026-12-27  
**Scope:** A focused `/coding` workspace with the problem at left, editor in the center, and the existing Sara conversation at right.  
**Audit mode:** First-party LeetCode product documentation/release notes, W3C WCAG 2.2, and inspection of Sara's current chat/workspace implementation.

## Verdict

The layout has a defensible desktop use case: it keeps the problem, code, and Sara's feedback in view during one work loop. LeetCode's official release notes confirm a shipped contest layout that puts the question description, editor, and debug window on one screen. That supports the general workbench pattern; it does **not** prove that three always-visible columns work well at laptop widths or that Sara should replace LeetCode's editor with a full IDE.

Proceed only as a responsive presentation of the existing challenge and existing conversation. On wide content areas, show three panes. Below their measured minimum widths, collapse panes into a two-pane or single-pane view with explicit Problem / Code / Sara controls. Preserve one active chat and one coding session across every layout transition. Do not add a code-editor dependency or cloud draft service for this layout.

The current code has a concrete context/state hazard that must be resolved before the new layout ships: a dock request carries a challenge `targetId`, but `ChatWindow` binds the workspace to the latest coding challenge rather than resolving that target; the docked session also mounts separately from the inline session that owns the unsaved textarea draft.

## Evidence

### Shipped coding-product patterns

- LeetCode's first-party [Start your Coding Practice guide](https://support.leetcode.com/hc/en-us/articles/360012016874-Start-your-Coding-Practice) documents separate question content, a CodeMirror-backed editor, language templates, editor shortcuts/settings, a full-screen editor, and a testing/output panel. The article includes LeetCode-hosted screenshots, although the screenshots are dated 2018 and should be treated as evidence of established surfaces rather than current pixel-level design.
- LeetCode's current first-party [Two Sum problem page](https://leetcode.com/problems/two-sum/) and its [description route](https://leetcode.com/problems/two-sum/description/) expose the problem statement alongside Code, Testcase, and Test Result sections in the same coding task. The page extraction confirms these product surfaces, but does not establish that all are simultaneously visible at a given viewport; the official release notes below are the source for that stronger claim.
- LeetCode's first-party [Feature Release Notes](https://leetcode.com/discuss/post/5736503/) say the May 2024 contest question page was changed to a dynamic layout that displays the question description, code editor, and debug window on the same screen. The same release history added a minimalist Focus Mode in May 2025, and later describes Ask Leet problem context and cloud code-draft controls. This is evidence for both concurrent work surfaces and a user-controlled focus state; it does not document the exact problem/editor/AI-chat three-column composition proposed here.
- The same official guide says code drafts are temporarily held in local storage, and the release notes later add cloud draft sync controls. This signals that learners can lose meaningful work when editor state is treated as disposable. It supports preserving the current draft across pane changes; it does not justify adding cross-device persistence to this Sara layout.
- LeetCode-hosted user feedback has reported crowding on a 13-inch laptop and awkward editor/result layouts. Those posts are anecdotal and not representative research, so they are risk signals only: [split-screen too crowded on a laptop](https://leetcode.com/discuss/post/1134026/feedback/), [run results taking the editor space](https://leetcode.com/discuss/post/176998/how-to-edit-code-and-see-run-code-results-at-the-same-time/).

### Accessibility and platform requirements

- WCAG 2.2 Success Criterion 1.4.10 requires content to reflow without page-level two-dimensional scrolling at a 320 CSS-pixel viewport, except for parts whose use or meaning requires a two-dimensional layout. A code editing surface can justify horizontal code scrolling; the whole three-pane application cannot rely on horizontal scrolling to expose the problem and chat. [WCAG 2.2 Reflow](https://www.w3.org/TR/WCAG22/#reflow), [W3C understanding Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
- WCAG 2.1.1 requires functionality to work through a keyboard interface. WCAG 2.4.3 requires a focus order that preserves meaning and operability, and 2.4.11 requires focused components not to be entirely obscured. Those matter when introducing multiple scroll regions, collapsible panes, and resize handles. [WCAG 2.2 Keyboard](https://www.w3.org/TR/WCAG22/#keyboard), [Focus Order](https://www.w3.org/TR/WCAG22/#focus-order), [Focus Not Obscured](https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum)
- CSS Grid is a suitable existing browser layout primitive for named columns and explicit tracks. It can place regions in responsive tracks without adding a runtime editor or layout dependency; it does not itself solve the pane-width or accessibility decisions. [MDN: CSS Grid layout](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Grid_layout)

### Sara implementation facts

- The challenge is currently shown inline in `ChatMessages.tsx` and can also be opened with a `lab_dock` payload whose `targetId` is the challenge id (`ChatMessages.tsx:2137-2165`).
- `ChatWindow.tsx:7307-7329` finds the latest coding challenge and passes it to `RightWorkspacePanel` without matching it to `activeWorkspacePanel.targetId`. If a thread has multiple challenges, a dock request can be rendered against the wrong challenge.
- The inline and docked paths mount separate `CodingChallengeSession` instances. `CodingChallengeCard.tsx:357` owns the unsaved code in component-local state, while `CodingChallengeSession.tsx:27-31` owns challenge/grade/error/submission state locally. The dock binding passes challenge and grade but no code draft. Moving between those instances can show stale starter code or discard an in-progress draft.
- The existing right panel is a two-surface arrangement (ChatWindow plus one panel): minimum width 320px, default width 480px, maximum 65% of viewport, and a full-height drawer under 768px (`workspacePanelLayout.ts:3-7`, `RightWorkspacePanel.tsx:364-401`). Its resize separator already supports keyboard arrow resizing. A third persistent pane would consume width beyond this current pattern.

## Findings and triage

### W-01 — Concurrent problem, editor, and conversation can reduce context switching

**Evidence:** LeetCode's official contest release notes explicitly describe question description, editor, and debug window together on one screen. Sara's challenge already has a separate workspace-panel path, so the proposed composition can reuse current product surfaces instead of introducing a new activity.

**Failure mode if omitted:** Learners scroll between the challenge prompt and code, then leave the challenge surface to ask Sara about an error. The prompt, current code, and the explanation can drift apart or require repeated copy/paste.

**Triage:** `ACT NOW (P1)` for a wide-screen, challenge-specific workspace that keeps those three existing surfaces available together. Keep an explicit way to focus or close panes; do not force the three-pane view on every viewport or every chat.

### W-02 — Challenge identity and unsaved code must survive pane changes

**Evidence:** Current dock payloads identify the requested challenge, but the workspace binding selects the latest challenge independently. Both inline and docked `CodingChallengeSession` components then own separate local state, including the editor draft.

**Failure mode:** The learner opens an older challenge and sees a newer one, or types code inline, opens the workspace, and sees a fresh starter template. A stale/wrong challenge response can also be attributed to the current chat turn, making Sara's feedback look unrelated to the visible editor.

**Triage:** `ACT NOW (P0/P1)` before three-pane integration. Resolve the session by the exact `(conversationId, challengeId)` target and keep one draft/session owner while changing presentation. The same chat transcript, message ordering, submission callbacks, grading, and Sara follow-up must remain bound to the selected conversation. In-session continuity is required; cross-device sync is not.

### W-03 — Three fixed columns fail at medium and narrow widths

**Evidence:** A practical minimum is roughly 320px for the problem, 480px for code, and 320px for chat, before gutters and dividers. That is already about 1,120px of content width; the actual app shell reduces available width further. The existing workspace panel can take up to 65% of the viewport. WCAG Reflow also requires a usable narrow presentation.

**Failure mode:** At laptop split-screen, 200%/400% zoom, or mobile width, the prompt and chat shrink to unreadable columns while the code editor loses line context; horizontal page scrolling then hides controls or makes users track multiple axes.

**Triage:** `ACT NOW (P1)` for responsive collapse as part of the redesign. Use the available content width (after app navigation) rather than screen model as the decision input. A three-pane mode should require approximately 1,200 CSS px of usable content width as a starting prototype threshold, then be adjusted from rendered screenshots. Below it, show two panes with an explicit pane switch; at narrow widths, show one pane at a time with clear Problem / Code / Sara controls. Keep code's own horizontal scrolling contained to the editor.

### W-04 — Pane navigation, resizing, and multiple scroll regions need keyboard semantics

**Evidence:** WCAG 2.1.1/2.4.3/2.4.11 cover keyboard operation, meaningful focus order, and visible focused controls. Sara's current resizer is already keyboard-adjustable; that is a reusable pattern. Three panes introduce separate vertical scroll regions and collapse controls that can otherwise leave focus behind an overlay or in a hidden pane.

**Failure mode:** A keyboard user reaches the chat pane before the visually preceding editor, loses focus when a pane collapses, cannot resize panes, or has the focused composer/editor obscured by a pane transition.

**Triage:** `ACT NOW (P1)` with the layout. Label each pane as a named region with a heading; preserve visual left-to-right focus order; keep separators keyboard-operable; move focus to the newly selected pane when switching; return focus to the invoking control when closing a pane; and retain visible focus indicators. Do not make the editor's Tab key navigate panes when code indentation is expected; provide a separate, discoverable pane-navigation path.

### W-05 — The layout does not require replacing the textarea with a full IDE

**Evidence:** LeetCode documents a richer CodeMirror integration, language templates, shortcuts, editor settings, fullscreen, and test results. That is a mature coding product with broader editing needs. Sara's requested change is spatial organization of an existing challenge card and conversation, and the challenge contract currently submits one code string through its existing session callbacks.

**Failure mode:** Pulling in Monaco/CodeMirror to make the three columns look like an IDE increases bundle and integration weight while leaving the more immediate wrong-challenge/draft-loss issues unresolved. It also risks implying syntax-aware behavior across Python, C/C++, Java, JavaScript, HTML, and CSS that this task does not define.

**Triage:** `REJECT / KILL` an editor library/dependency as part of the workspace redesign. Keep the current textarea and its scoped keyboard indentation behavior. `SCALE-GATED (DEFER)` syntax highlighting, language services, auto-completion, formatter-on-type, and cross-device code draft sync until measured user demand or evaluation data establishes a coding-editor gap beyond layout and basic typing.

### W-06 — Always-on three-pane mode can undermine focus

**Evidence:** LeetCode's official release notes added a minimalist Focus Mode while also expanding coding tools. This is evidence that a mature coding product treats reduced distraction as a useful alternative, not proof that Sara's current users prefer it.

**Failure mode:** Sara's live responses, prompt, editor, and result cards compete for attention and visual width; users may lose the clear work target while solving a problem.

**Triage:** `SCALE-GATED (DEFER)` making the tri-pane workspace the universal chat default. Keep the normal chat path available and enter the workspace from a challenge action (or when a challenge starts on a sufficiently wide viewport). Add a measurable trigger before broadening the default, such as completion/abandonment comparison for coding sessions and reported editor context-switching pain.

## Exact scope boundary

**In scope:** Recompose the existing challenge prompt/hints, existing code editor/session, and the active Sara conversation into three named desktop panes when usable width supports them; preserve the exact conversation and challenge identity; keep one unsaved code draft across dock/open/close, resizing, and responsive collapse; make pane switching and resizing keyboard-operable; test the layout at narrow widths and zoom.

**Out of scope:** A new editor library or IDE subsystem; new language execution; changes to coding challenge APIs/contracts or grading; new prompts or slash commands; duplicating or creating a second Sara conversation; cross-device draft synchronization; broad redesign of unrelated workspace surfaces.

## Sources reviewed

- [LeetCode Support — Start your Coding Practice](https://support.leetcode.com/hc/en-us/articles/360012016874-Start-your-Coding-Practice)
- [LeetCode — Two Sum](https://leetcode.com/problems/two-sum/)
- [LeetCode — Two Sum description](https://leetcode.com/problems/two-sum/description/)
- [LeetCode Support — Why editor solutions can disappear](https://support.leetcode.com/hc/en-us/articles/360011934853-Why-all-my-solutions-in-the-code-editor-suddenly-went-missing)
- [LeetCode — Feature Release Notes](https://leetcode.com/discuss/post/5736503/)
- [WCAG 2.2 — Reflow (1.4.10)](https://www.w3.org/TR/wcag/#reflow)
- [WCAG 2.2 — Keyboard (2.1.1)](https://www.w3.org/TR/WCAG22/#keyboard)
- [WCAG 2.2 — Focus Order (2.4.3)](https://www.w3.org/TR/WCAG22/#focus-order)
- [WCAG 2.2 — Focus Not Obscured (2.4.11)](https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum)
- [MDN — CSS Grid layout](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Grid_layout)
- [LeetCode Discuss — anecdotal laptop crowding feedback](https://leetcode.com/discuss/post/1134026/feedback/)
- [LeetCode Discuss — anecdotal editor/output layout feedback](https://leetcode.com/discuss/post/176998/how-to-edit-code-and-see-run-code-results-at-the-same-time/)
