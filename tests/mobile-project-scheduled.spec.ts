import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const screenshots = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../audit-screenshots/state-project-scheduled"
);
const viewports = [
  { name: "320", width: 320, height: 844 },
  { name: "375", width: 375, height: 812 },
  { name: "414", width: 414, height: 896 },
  { name: "768", width: 768, height: 1024 },
  { name: "667x375", width: 667, height: 375 },
  { name: "1024", width: 1024, height: 900 },
  { name: "1440", width: 1440, height: 1000 },
];

type ProjectMode = "empty" | "large" | "error";
type TaskMode = "empty" | "loaded" | "error";
const longTaskTitle =
  "Quarterly review of the extraordinarily long scheduled task title at mobile widths";
const taskId = "6c1e8071-e8d5-4318-9460-80c58c5ec559";
const createdTaskId = "2e22a5b8-8d3e-4261-9171-0125b66d66bf";

function projectFixtures(mode: ProjectMode) {
  if (mode === "error")
    return {
      status: 503,
      body: {
        error:
          "Could not load projects from your account. This diagnostic contains enough detail to test wrapping on narrow screens.",
      },
    };
  const projects =
    mode === "large"
      ? Array.from({ length: 32 }, (_, index) => ({
          id: `fixture-project-${index}`,
          name:
            index === 0
              ? "Alexandra's extraordinarily long mobile project name that should wrap cleanly"
              : `Fixture project ${index + 1}`,
          description:
            index === 0
              ? "A deliberately long project description that checks responsive wrapping and card height at phone widths."
              : `Fixture project description ${index + 1}`,
          customInstructions: "Keep the project focused on readable long-form content.",
          files: [],
          sessions: [],
          colorTag: "indigo",
          createdAt: 1_700_000_000_000 - index * 1000,
          updatedAt: 1_700_000_000_000 - index * 1000,
          sessionCount: index % 4,
        }))
      : [];
  return { status: 200, body: { projects } };
}

function taskFixture(title = longTaskTitle, id = taskId) {
  return {
    id,
    title,
    prompt:
      "Review the latest project activity, summarize changes, and identify the next useful action. This is intentionally long enough to test wrapping.",
    icon: "📊",
    frequency: "daily",
    time: "09:00",
    timezone: "Asia/Kolkata",
    isActive: true,
    model: "gpt-6-astra",
    effort: "Medium",
    notifications: "Important updates",
    startInNewChat: false,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    lastRunAt: null,
    nextRunAt: null,
  };
}

async function installSessionAndFixtures(
  page: Page,
  modes: { projects: ProjectMode; tasks: TaskMode }
) {
  await page.addInitScript(() => {
    localStorage.setItem("sara-e2e-signed-out", "false");
    for (const feature of ["projects", "scheduled_tasks"]) {
      localStorage.setItem(`sara_${feature}_intro_v7_e2e-sara-mobile-user`, "true");
    }
    localStorage.setItem("shoebox_scheduled_tasks_imported_v1", "imported");
  });
  await page.route("**/api/projects", async (route) => {
    const result = projectFixtures(modes.projects);
    await route.fulfill({
      status: result.status,
      contentType: "application/json",
      body: JSON.stringify(result.body),
    });
  });
  await page.route("**/api/scheduled-tasks**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (modes.tasks === "error" && method === "GET") {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error:
            "Scheduled tasks could not be loaded. This deliberately long error tests narrow-screen wrapping.",
        }),
      });
      return;
    }
    if (url.pathname === "/api/scheduled-tasks" && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ tasks: modes.tasks === "loaded" ? [taskFixture()] : [] }),
      });
      return;
    }
    if (method === "POST" || method === "PUT") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const id = method === "POST" ? createdTaskId : taskId;
      await route.fulfill({
        status: method === "POST" ? 201 : 200,
        contentType: "application/json",
        body: JSON.stringify({
          task: { ...taskFixture(String(body.title || "New task"), id), ...body, id },
        }),
      });
      return;
    }
    if (method === "DELETE") {
      await route.fulfill({ status: 204, body: "" });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ runs: [] }),
    });
  });
  await page.route("**/api/credentials", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ providers: ["openai"] }),
    })
  );
}

async function inspectState(page: Page, label: string, viewport: (typeof viewports)[number]) {
  const dimensions = await page.evaluate(() => {
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden";
    };
    const controls = Array.from(
      document.querySelectorAll(
        "button, a[href], input, select, textarea, [role=button], [role=checkbox]"
      )
    )
      .filter(visible)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          text: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 60),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      });
    const smallInputs = Array.from(document.querySelectorAll("input, select, textarea"))
      .filter(visible)
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16);
    const missingInputMetadata = Array.from(document.querySelectorAll("input"))
      .filter(visible)
      .filter((el) => !el.getAttribute("type") || !el.getAttribute("autocomplete"));
    // Sara zooms <html> (85% on desktop), so scroll widths are in zoomed CSS px; convert them
    // to viewport px before comparing with the viewport width.
    const pageOverflow =
      Math.round(
        document.documentElement.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ) > innerWidth ||
      Math.round(document.body.scrollWidth * Number(document.documentElement.style.zoom || 1)) >
        innerWidth;
    const clipped = Array.from(document.querySelectorAll("body *"))
      .filter(visible)
      .some((el) => {
        const style = getComputedStyle(el);
        return (
          el.children.length === 0 &&
          !!el.textContent?.trim() &&
          (style.overflowX === "hidden" || style.textOverflow === "ellipsis") &&
          el.scrollWidth > el.clientWidth + 1
        );
      });
    return {
      pageOverflow,
      smallTargets: controls.filter((c) => c.width < 44 || c.height < 44),
      smallInputs,
      missingInputMetadata,
      clipped,
    };
  });
  expect(dimensions.pageOverflow, `${label} at ${viewport.name}: page overflow`).toBe(false);
  if (viewport.width <= 1023) {
    expect(dimensions.clipped, `${label} at ${viewport.name}: clipped text`).toBe(false);
    expect(dimensions.smallTargets, `${label} at ${viewport.name}: small tap target`).toEqual([]);
  }
  if (viewport.width <= 767) {
    expect(dimensions.smallInputs, `${label} at ${viewport.name}: input text under 16px`).toEqual(
      []
    );
    expect(
      dimensions.missingInputMetadata,
      `${label} at ${viewport.name}: input missing type/autocomplete`
    ).toEqual([]);
  }
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({
    path: path.join(screenshots, `${label}-${viewport.name}.png`),
    animations: "disabled",
  });
}

async function renderAcrossViewports(
  page: Page,
  route: string,
  label: string,
  openState: () => Promise<void>,
  closeState?: () => Promise<void>
) {
  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(200);
    await openState();
    await inspectState(page, label, viewport);
    if (closeState) await closeState();
  }
}

test.describe("Projects and scheduled-task mobile states", () => {
  test.setTimeout(300_000);

  test("projects empty, long-list and error states remain usable at every viewport", async ({
    page,
  }) => {
    const modes = { projects: "empty" as ProjectMode, tasks: "empty" as TaskMode };
    await installSessionAndFixtures(page, modes);
    for (const [name, nextMode, expected] of [
      ["projects-empty", "empty", "Looking to start a project?"],
      ["projects-long", "large", "Showing 32 of 32 projects"],
      ["projects-error", "error", "Could not load projects from your account."],
    ] as const) {
      modes.projects = nextMode;
      await renderAcrossViewports(page, "/projects", name, async () => {
        if (name === "projects-error") await expect(page.getByText(expected)).toBeVisible();
        else await expect(page.getByText(expected)).toBeVisible();
      });
    }
  });

  test("project creation dialog opens, validates input, and closes at every viewport", async ({
    page,
  }) => {
    await installSessionAndFixtures(page, { projects: "empty", tasks: "empty" });
    await renderAcrossViewports(
      page,
      "/projects",
      "project-create-dialog",
      async () => {
        const create = page.getByRole("button", { name: "New project" }).last();
        await expect(create).toBeVisible();
        await create.click();
        const dialog = page.getByRole("dialog");
        await expect(dialog.getByRole("heading", { name: "Create a project" })).toBeVisible();
        const input = dialog.locator('input[type="text"]');
        await expect(input).toBeVisible();
        await input.fill("Mobile workflow project");
      },
      async () => {
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("button", { name: "Create project" }).click();
        await expect(dialog).toHaveCount(0);
        await expect(page.getByText("Mobile workflow project").first()).toBeVisible();
      }
    );
  });

  test("project detail and edit-details drawer open and close at every viewport", async ({
    page,
  }) => {
    await installSessionAndFixtures(page, { projects: "large", tasks: "empty" });
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/projects", { waitUntil: "domcontentloaded" });
      const project =
        "Alexandra's extraordinarily long mobile project name that should wrap cleanly";
      const projectCard = page.getByRole("button", { name: project, exact: true });
      await expect(projectCard).toBeVisible();
      await projectCard.click();
      await expect(page.getByText("Project workspace")).toBeVisible();
      await inspectState(page, "project-detail", viewport);
      await page.getByRole("button", { name: new RegExp(project) }).click();
      await page.getByRole("button", { name: "Edit project details" }).click();
      const drawer = page.getByRole("dialog");
      await expect(drawer.getByRole("heading", { name: "Project details" })).toBeVisible();
      await inspectState(page, "project-edit-details", viewport);
      const updatedName = `Updated mobile project ${viewport.name}`;
      await drawer.locator('input[type="text"]').fill(updatedName);
      // Until the server confirms an edit, the app keeps it on the device and shows it after a
      // reload, so the next size would not find the project under its old name.
      const saveResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/projects" &&
          response.request().method() === "PUT"
      );
      await drawer.getByRole("button", { name: "Save project" }).click();
      await expect(drawer).toHaveCount(0);
      await expect(page.getByText(updatedName).first()).toBeVisible();
      await saveResponse;
    }
  });

  test("scheduled empty, loaded and error states render across every viewport", async ({
    page,
  }) => {
    const modes = { projects: "empty" as ProjectMode, tasks: "empty" as TaskMode };
    await installSessionAndFixtures(page, modes);
    for (const [name, nextMode, expected] of [
      ["scheduled-empty", "empty", "No scheduled tasks yet"],
      ["scheduled-loaded", "loaded", longTaskTitle],
      ["scheduled-error", "error", "Scheduled tasks could not be loaded."],
    ] as const) {
      modes.tasks = nextMode;
      await renderAcrossViewports(page, "/scheduled", name, async () => {
        await page.getByRole("region", { name: "Scheduled tasks" }).waitFor();
        if (name === "scheduled-error")
          await expect(page.getByRole("status")).toContainText(expected);
        else if (name === "scheduled-loaded") {
          await expect(
            page.getByRole("button", { name: `View scheduled task ${longTaskTitle}` })
          ).toBeVisible();
        } else await expect(page.getByText(expected)).toBeVisible();
      });
    }
  });

  test("scheduled task detail and create/edit dialogs are reachable at every viewport", async ({
    page,
  }) => {
    const modes = { projects: "empty" as ProjectMode, tasks: "loaded" as TaskMode };
    await installSessionAndFixtures(page, modes);
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/scheduled", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("region", { name: "Scheduled tasks" })).toBeVisible();
      await page.getByRole("button", { name: "Create new task" }).click();
      const createDialog = page.getByRole("dialog").last();
      await expect(createDialog.getByRole("heading", { name: "Schedule a task" })).toBeVisible();
      await inspectState(page, "scheduled-create-dialog", viewport);
      const createdTitle = `Mobile task ${viewport.name}`;
      await createDialog.locator('input[placeholder="Task title (optional)"]').fill(createdTitle);
      await createDialog
        .locator('textarea[placeholder="Instructions..."]')
        .fill("Review the latest mobile project activity and provide a short summary.");
      const createResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/scheduled-tasks" &&
          response.request().method() === "POST"
      );
      await createDialog.getByRole("button", { name: "Create", exact: true }).click();
      await createResponse;
      await expect(page.getByRole("heading", { name: "Schedule a task" })).toHaveCount(0);
      await expect(page.getByText(createdTitle).first()).toBeVisible();
      const backToList = page.getByRole("button", { name: "Back to task list" });
      if (viewport.width < 768) await backToList.click();
      await page.getByRole("button", { name: `View scheduled task ${longTaskTitle}` }).click();
      await expect(page.getByRole("heading", { name: longTaskTitle, exact: true })).toBeVisible();
      await inspectState(page, "scheduled-detail", viewport);
      await page.getByRole("button", { name: "Task options" }).click();
      await page.getByRole("button", { name: "Edit Task", exact: true }).click();
      const editDialog = page.getByRole("dialog").last();
      await expect(editDialog.getByRole("heading", { name: "Edit scheduled task" })).toBeVisible();
      await inspectState(page, "scheduled-edit-dialog", viewport);
      const updatedTitle = `Edited mobile task ${viewport.name}`;
      await editDialog.locator('input[placeholder="Task title (optional)"]').fill(updatedTitle);
      const updateResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === `/api/scheduled-tasks/${taskId}` &&
          response.request().method() === "PUT"
      );
      await editDialog.getByRole("button", { name: "Save", exact: true }).click();
      await updateResponse;
      await expect(page.getByRole("heading", { name: "Edit scheduled task" })).toHaveCount(0);
      await expect(page.getByText(updatedTitle).locator("visible=true").first()).toBeVisible();
    }
  });
});
