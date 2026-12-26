import assert from "node:assert/strict";
import test from "node:test";
import type { ProjectItem, ProjectSession } from "./projectTypes";
import { applyProjectSessionUpdate } from "./projectUpdates";

test("session updates preserve newer project fields from concurrent edits", () => {
  const currentSession: ProjectSession = {
    id: "session-1",
    projectId: "project-1",
    title: "Original session",
    createdAt: 100,
    updatedAt: 300,
    messages: [{ id: "message-1", role: "user", content: "new reply", timestamp: "now" }],
  };
  const currentProject: ProjectItem = {
    id: "project-1",
    name: "Renamed while the model was responding",
    description: "Recent description",
    colorTag: "stone",
    createdAt: 50,
    updatedAt: 500,
    sessionCount: 1,
    files: [
      {
        id: "file-1",
        name: "new-notes.txt",
        size: 4,
        type: "text/plain",
        content: "new",
      },
    ],
    sessions: [currentSession],
  };
  const staleSessionUpdate: ProjectSession = {
    ...currentSession,
    title: "Original session",
    updatedAt: 400,
    messages: [{ id: "message-1", role: "user", content: "streamed reply", timestamp: "later" }],
  };

  const [updatedProject] = applyProjectSessionUpdate(
    [currentProject],
    currentProject.id,
    staleSessionUpdate
  );

  assert.ok(updatedProject);
  assert.equal(updatedProject.name, currentProject.name);
  assert.equal(updatedProject.description, currentProject.description);
  assert.deepEqual(updatedProject.files, currentProject.files);
  assert.deepEqual(updatedProject.sessions, [staleSessionUpdate]);
  assert.equal(updatedProject.updatedAt, currentProject.updatedAt);
});

test("session updates advance project updatedAt when session timestamp is newer", () => {
  const currentSession: ProjectSession = {
    id: "session-1",
    projectId: "project-1",
    title: "Session 1",
    createdAt: 100,
    updatedAt: 200,
    messages: [],
  };
  const currentProject: ProjectItem = {
    id: "project-1",
    name: "Project 1",
    colorTag: "stone",
    createdAt: 100,
    updatedAt: 200,
    sessionCount: 1,
    sessions: [currentSession],
  };
  const newerSession: ProjectSession = {
    ...currentSession,
    updatedAt: 600,
    messages: [{ id: "m1", role: "assistant", content: "Fresh reply", timestamp: "later" }],
  };

  const [updatedProject] = applyProjectSessionUpdate(
    [currentProject],
    currentProject.id,
    newerSession
  );

  assert.ok(updatedProject);
  assert.equal(updatedProject.updatedAt, 600);
  assert.deepEqual(updatedProject.sessions, [newerSession]);
});

test("session updates only target the matching session ID and keep other sessions intact", () => {
  const session1: ProjectSession = {
    id: "session-1",
    projectId: "project-1",
    title: "Session 1",
    createdAt: 100,
    updatedAt: 200,
    messages: [],
  };
  const session2: ProjectSession = {
    id: "session-2",
    projectId: "project-1",
    title: "Session 2",
    createdAt: 150,
    updatedAt: 250,
    messages: [],
  };
  const currentProject: ProjectItem = {
    id: "project-1",
    name: "Project 1",
    colorTag: "emerald",
    createdAt: 100,
    updatedAt: 300,
    sessionCount: 2,
    sessions: [session1, session2],
  };

  const updatedSession2: ProjectSession = {
    ...session2,
    title: "Updated Session 2 Title",
    updatedAt: 350,
  };

  const [updatedProject] = applyProjectSessionUpdate(
    [currentProject],
    currentProject.id,
    updatedSession2
  );

  assert.ok(updatedProject);
  assert.equal(updatedProject.sessions?.length, 2);
  assert.deepEqual(updatedProject.sessions?.[0], session1);
  assert.deepEqual(updatedProject.sessions?.[1], updatedSession2);
  assert.equal(updatedProject.updatedAt, 350);
});

test("session updates ignore non-matching project IDs", () => {
  const project: ProjectItem = {
    id: "project-1",
    name: "Project 1",
    colorTag: "stone",
    createdAt: 100,
    updatedAt: 200,
    sessionCount: 0,
    sessions: [],
  };
  const dummySession: ProjectSession = {
    id: "session-other",
    projectId: "project-other",
    title: "Other",
    createdAt: 100,
    updatedAt: 400,
    messages: [],
  };

  const results = applyProjectSessionUpdate([project], "project-other", dummySession);
  assert.equal(results.length, 1);
  assert.equal(results[0], project);
});

test("session updates handle project with undefined sessions array gracefully", () => {
  const projectWithoutSessions: ProjectItem = {
    id: "project-no-sessions",
    name: "Project without sessions",
    colorTag: "terracotta",
    createdAt: 100,
    updatedAt: 200,
    sessionCount: 0,
  };
  const sessionUpdate: ProjectSession = {
    id: "session-1",
    projectId: "project-no-sessions",
    title: "New Session",
    createdAt: 150,
    updatedAt: 280,
    messages: [],
  };

  const [result] = applyProjectSessionUpdate(
    [projectWithoutSessions],
    "project-no-sessions",
    sessionUpdate
  );
  assert.ok(result);
  assert.deepEqual(result.sessions, []);
  assert.equal(result.updatedAt, 280);
});

test("session rename preserves conversation messages and updates session title and timestamp", () => {
  const initialSession: ProjectSession = {
    id: "sess-claude-parity",
    projectId: "proj-1",
    title: "Initial title",
    createdAt: 1000,
    updatedAt: 1000,
    messages: [
      { id: "m1", role: "user", content: "Analyze market data", timestamp: "t1" },
      { id: "m2", role: "assistant", content: "Here is the summary.", timestamp: "t2" },
    ],
  };
  const project: ProjectItem = {
    id: "proj-1",
    name: "Market Research",
    colorTag: "stone",
    createdAt: 500,
    updatedAt: 1000,
    sessionCount: 1,
    sessions: [initialSession],
  };

  const renamedSession: ProjectSession = {
    ...initialSession,
    title: "Market Q3 Financials Analysis",
    updatedAt: 1500,
  };

  const [updatedProject] = applyProjectSessionUpdate([project], project.id, renamedSession);
  assert.ok(updatedProject);
  assert.equal(updatedProject.sessions?.[0].title, "Market Q3 Financials Analysis");
  assert.equal(updatedProject.sessions?.[0].messages.length, 2);
  assert.equal(updatedProject.updatedAt, 1500);
});
