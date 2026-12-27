import assert from "node:assert/strict";
import { test } from "node:test";
import { isReadingTool } from "./mcpToolSafety.js";

const reads = (server: string, tool: string, isReadOnly?: boolean) =>
  isReadingTool({ origin: { server, tool }, isReadOnly });

test("tools that write don't pass for reading ones, whatever their names look like", () => {
  for (const [server, tool] of [
    ["Supabase", "execute_sql"],
    ["Supabase", "apply_migration"],
    ["Supabase", "reset_branch"],
    ["Atlassian", "createJiraIssue"],
    ["Atlassian", "transitionJiraIssue"],
    ["Atlassian", "editJiraIssue"],
    ["Google Calendar", "respond_to_event"],
    ["Google Drive", "share_file"],
    ["Gmail", "label_thread"],
    ["Gmail", "send_message"],
    ["Linear", "save_issue"],
    ["GitHub", "fork_repository"],
    ["GitHub", "create_issue"],
    ["Slack", "slack_post_message"],
    ["Mail", "mark_as_read"],
    ["Shop", "get_or_create_customer"],
    ["Files", "search-and-replace"],
    ["SendGrid", "send_list_email"],
    ["Tools", "do_it"],
    ["Tools", ""],
  ] as const) {
    assert.equal(reads(server, tool), false, `${server} ${tool}`);
  }
});

test("a name that begins with a word for reading is enough", () => {
  for (const [server, tool] of [
    ["GitHub", "list_issues"],
    ["GitHub", "get_commit"],
    ["Gmail", "get_thread"],
    ["Slack", "slack_search_messages"],
    ["Notion", "notion-fetch"],
    ["Atlassian", "searchJiraIssuesUsingJql"],
    ["Google Calendar", "google_calendar_list_events"],
    ["HubSpot", "hubspot-get-contact"],
  ] as const) {
    assert.equal(reads(server, tool), true, `${server} ${tool}`);
  }
});

test("what the server says counts, except for a name that contradicts it", () => {
  assert.equal(reads("Supabase", "execute_sql", true), true);
  assert.equal(reads("Context7", "resolve-library-id", true), true);
  assert.equal(reads("GitHub", "list_issues", false), false);
  assert.equal(reads("GitHub", "delete_repository", true), false);
  assert.equal(isReadingTool({ isReadOnly: true }), false);
});
