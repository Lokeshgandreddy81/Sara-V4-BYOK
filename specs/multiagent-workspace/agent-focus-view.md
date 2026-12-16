# Agent focus view and nested sidebar

Goal: make child agents feel like first-class sessions. A quick look stays in the side panel; a
full view opens a whole screen for one worker; the sidebar nests agents under the chat that
started them instead of listing them in a flat block above Recents.

Owner: Claude (Coordinator and implementer). Tasks share `ChatWindow.tsx`,
`AgentInspectorDrawer.tsx` and `AgentSwarmPanel.tsx`, so they run in order with a gate after each.

## Tasks

| Task | What                       | Write scope                                                                                                                                                              | Done when                                                                                                                                                                                                                                                                                                                                              |
| ---- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T1   | Truthful status and counts | `AgentSwarmPanel.tsx`, `SubagentLifecycleDock.tsx`, `workspaceNavigation.ts`, `ChatWindow.tsx` (steer mode only)                                                         | Queued shows "Queued" with a grey dot; the dock counts only live agents ("N subagents working · k awaiting approval") so it never disagrees with the panel; one-way notes show no "In progress" pill and unanswered requests in a settled swarm say "No reply"; a message to an agent awaiting approval steers it instead of starting a follow-up run. |
| T2   | Inspector polish           | `AgentInspectorDrawer.tsx`                                                                                                                                               | The objective renders as a task card, not a user bubble; the header shows the live action instead of "Thinking"; small labels on handoff cards meet 4.5:1 in every theme.                                                                                                                                                                              |
| T3   | Approval on the agent      | `permissionGate.ts`, `SessionPermissionDock.tsx`, `AgentSwarmPanel.tsx`, `AgentInspectorDrawer.tsx`, `ChatMessages.tsx`, `ChatWindow.tsx`, new `SubagentApprovalBar.tsx` | The parser keeps `subagentId`/`subagentName`; the dock names the requesting agent; the agent's row and its inspector show Allow once / Deny for its own pending request, wired to the same decision handler.                                                                                                                                           |
| T4   | Full-screen agent view     | `ChatWindow.tsx`, `AgentInspectorDrawer.tsx`, new `AgentFocusHeader.tsx`, `workspaceNavigation.ts`                                                                       | Opening a child from the sidebar, or Expand in the side panel, shows a full view with a breadcrumb back to the parent chat, sibling tabs with status dots, a two-column body on wide screens and the composer. Escape or the breadcrumb returns to the chat. `pane=full` in the URL restores it on reload.                                             |
| T5   | Nested sidebar             | `ChatSidebar.tsx`, new `SidebarAgentNest.tsx`, `ChatWindow.tsx` (props only), affected tests                                                                             | The flat "Child sessions" block is gone. Each chat row with agents shows a dot and a count; its agents are listed under it, expanded while any are live or the chat is open. A `?filter=` deep link still narrows the nested lists.                                                                                                                    |
| T6   | Verification               | tests only                                                                                                                                                               | Unit tests for each task, updated e2e specs, theme screenshots in light and dark at desktop and 390px, and the full gate set green.                                                                                                                                                                                                                    |

## Revision: agents workspace (replaces T4's entry point)

User feedback on the shipped T4: a single agent full screen is not what was asked for. The count
pill on a chat row now opens an **agents workspace** for that chat:

- **Left:** every agent of the chat (`AgentsWorkspaceRail`), most urgent first, with a back arrow
  to the normal chat screen. It replaces the sidebar while open.
- **Middle:** the chat itself, unchanged: Sara's thread, the swarm panel and its composer.
- **Right:** one agent's session in the side panel, whichever is picked on the left. The pill
  picks the most urgent agent; an agent row in the sidebar picks that agent.
- `?pane=agents` reopens the workspace on reload. Leaving the chat or the chat view closes it.
- Phones show the left column as a drawer: the pill opens the list, and a tapped agent opens full
  screen.

The list merges, by freshness: run snapshots saved in the chat's messages, then the server's child
sessions (they know about pending approvals), then the live run. The single-agent full layout
stays available from the side panel's layout menu but is no longer where the sidebar leads.

## Decisions

- Full view reuses the existing `full` workspace layout (absolute over the chat area at `xl`, so the
  sidebar stays visible; full viewport below `xl`) instead of adding a router route.
- Queued agents keep the server's `active` bucket for filters and counts (the server owns that
  rule); only the label and dot in the agent row change.
- The sidebar drops its status dropdown. Filters were per-chat already; with nesting, an explicit
  `?filter=` deep link applies to every nested list instead.
- Inline approval uses the run's single pending permission request. A request with no
  `subagentId` belongs to Sara and stays only in the composer dock.
- An approval bar answers the request it shows: it passes that request's id, and the decision
  is ignored if a different request has replaced it in the meantime.

- `waiting_approval` counts as live everywhere through one helper, `isLiveSubagentStatus`
  (`workspaceNavigation.ts`). Stop, terminal reconciliation, steering, the dock and the cancel
  button all use it.

## Bugs found and fixed while building this

- **Ghost "awaiting approval" agents.** Stop and terminal reconciliation swept only `queued` and
  `running`, so an agent paused on approval stayed live after its run ended
  (`chatRunExecutor.ts`, `thinkingProgress.ts`). Covered by a `thinkingProgress` unit test.
- **The live panel vanished on a subagent approval.** A permission pause cleared all non-task
  progress, which hid every running sibling until the user answered. Swarm progress is now kept
  (`retainProgressOnPermissionPause`). Covered by a unit test and by
  `e2e/subagent-inline-approval.spec.ts`, which fails when the fix is removed.
- **The live panel collapsed on a subagent approval.** A permission event marked the run as
  "responding", which the panel reads as "the answer has started". A swarm pause now keeps the
  run's previous state (`chatRunExecutor.ts`). The e2e checks the panel's open state, since a
  collapsed panel still lays out its rows; it fails when the fix is removed.
- **"Active runs" in the sidebar counted only running agents,** so it said "1 subagent" while the
  dock said 2 were working (`ChatWindow.tsx`). It now uses the shared live-status helper.
- **A message to an agent awaiting approval started a new follow-up run** instead of steering the
  live one (`ChatWindow.tsx`).

## Known issues

- Only one permission request can be pending per run (the backend's design). When two subagents
  hit a gate together, the second waits until the first is answered, so only one row shows an
  approval bar at a time.
- Agent tabs in the full view list the agents of the open agent's swarm only. Agents from earlier runs of the
  same chat are reachable from the sidebar, not the tabs.
- The sidebar groups agents by the chat that started them; a chat that is not in Recents (for
  example, older than the loaded page) shows no nested agents until it is loaded.
