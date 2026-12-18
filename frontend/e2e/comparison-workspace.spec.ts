import { expect, test, type Locator } from "@playwright/test";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Resolves a theme token to the computed value `property` takes inside `scope`, so
 * style assertions follow the active color theme instead of pinning literal colors.
 */
function themeTokenValue(scope: Locator, token: `--${string}`, property: string) {
  return scope.evaluate(
    (element, [name, cssProperty]) => {
      const probe = document.createElement("span");
      probe.style.setProperty(cssProperty, `var(${name})`);
      element.append(probe);
      const value = getComputedStyle(probe).getPropertyValue(cssProperty);
      probe.remove();
      return value;
    },
    [token, property] as const
  );
}

function runFullTraceFixture(scenario: "valid" | "near-miss" | "always-invalid" | "sourced") {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const result = spawnSync(
    path.join(repoRoot, "node_modules/.bin/tsx"),
    ["backend/src/domains/chat/application/intelligentUiFullTraceFixture.ts", scenario],
    { cwd: repoRoot, encoding: "utf8", timeout: 15_000 }
  );
  if (result.error || result.status !== 0) {
    throw new Error("Full-trace backend fixture did not complete.");
  }
  const lastLine = result.stdout.trim().split("\n").at(-1);
  if (!lastLine) throw new Error("Full-trace backend fixture returned no result.");
  return JSON.parse(lastLine) as {
    scenario: string;
    content: string;
    requestCount: number;
    upstreamModelPath: string;
    adaptivePrompt?: boolean;
    jsonMime: boolean;
  };
}

test.describe("comparison workspace integration", () => {
  test("long completed messages collapse and expand with accessible arrows on desktop and mobile", async ({
    page,
  }) => {
    const longMessage = Array.from(
      { length: 30 },
      (_, index) =>
        `Section ${index + 1}: This is a long paragraph in the saved message. It stays available when collapsed and becomes fully readable when expanded. ` +
        "The response should be easy to scan without taking over the whole conversation." +
        (index === 29 ? " [Open resource](https://example.test)." : "")
    ).join("\n\n");
    await page.addInitScript((content) => {
      localStorage.setItem("intelligent_ui_full_trace_content", content);
    }, longMessage);
    await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "true"));

    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/intelligent-ui-chat-preview.html?case=near-miss");

      const expandButton = page.getByRole("button", { name: "Expand message" });
      await expect(expandButton).toBeVisible();
      await expect(expandButton).toHaveAttribute("aria-expanded", "false");
      const contentId = await expandButton.getAttribute("aria-controls");
      expect(contentId).toBeTruthy();
      const content = page.locator(`#${contentId}`);
      await expect
        .poll(() => content.evaluate((element) => element.getBoundingClientRect().height))
        .toBeLessThanOrEqual(320);

      await expandButton.click();
      const collapseButton = page.getByRole("button", { name: "Collapse message" });
      await expect(collapseButton).toHaveAttribute("aria-expanded", "true");
      await expect
        .poll(() => content.evaluate((element) => element.getBoundingClientRect().height))
        .toBeGreaterThan(320);

      await collapseButton.click();
      await expect(page.getByRole("button", { name: "Expand message" })).toHaveAttribute(
        "aria-expanded",
        "false"
      );
      const hiddenLink = content.getByRole("link", { name: "Open resource" });
      await hiddenLink.focus();
      await expect(page.getByRole("button", { name: "Collapse message" })).toHaveAttribute(
        "aria-expanded",
        "true"
      );
      await expect(hiddenLink).toBeFocused();
    }
  });

  test("comparison results lead the workspace and prose tables have a clean responsive surface", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "true"));
    await page.goto("/intelligent-ui-chat-preview.html?case=comparison-markdown");

    const frame = page.locator(".assistant-markdown-table-frame");
    const table = frame.getByRole("table");
    await expect(table).toBeVisible();
    await expect(table.getByRole("columnheader")).toHaveCount(4);
    await expect(table.locator("tbody tr > :first-child")).toHaveText([
      "Sony WH-1000XM5",
      "Bose QuietComfort Ultra",
      "Sennheiser Momentum 4",
    ]);
    const frameStyle = await frame.evaluate((element) => ({
      radius: getComputedStyle(element).borderTopLeftRadius,
      border: getComputedStyle(element).borderTopWidth,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(frameStyle.radius).toBe("12px");
    expect(frameStyle.border).toBe("1px");
    expect(frameStyle.scrollWidth - frameStyle.clientWidth).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator("body *").evaluateAll((elements) => {
      for (const element of elements) {
        if (element.scrollTop > 0) element.scrollTop = 0;
      }
    });
    await page.getByText("For daily commuting", { exact: false }).scrollIntoViewIfNeeded();
    await expect(page.locator(".assistant-mobile-table-row")).toHaveCount(3);
    await expect(page.locator(".assistant-mobile-table-row").first()).toContainText(
      "Sony WH-1000XM5"
    );
    const mobileRowBackground = await page
      .locator(".assistant-mobile-table-row")
      .first()
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(mobileRowBackground).toBe("rgba(0, 0, 0, 0)");
  });

  test("flag on ranks after dragging a weight and undo restores the winner", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "true"));
    await page.goto("/comparison-workspace-preview.html");

    const workspace = page.getByTestId("comparison-workspace");
    await expect(workspace).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.setViewportSize({ width: 375, height: 812 });
    const resultBounds = await workspace
      .getByRole("region", { name: "Options by criteria" })
      .boundingBox();
    const priorityBounds = await workspace.getByTestId("comparison-weight-controls").boundingBox();
    expect(resultBounds).not.toBeNull();
    expect(priorityBounds).not.toBeNull();
    if (resultBounds && priorityBounds) expect(resultBounds.y).toBeLessThan(priorityBounds.y);
    const alphaRow = page.getByRole("row", { name: /Alpha/ });
    const betaRow = page.getByRole("row", { name: /Beta/ });
    await expect(alphaRow.locator(".comparison-workspace-best-match")).toContainText("Top pick");

    const priceWeight = page.getByRole("slider", { name: "Price weight" });
    await priceWeight.scrollIntoViewIfNeeded();
    const bounds = await priceWeight.boundingBox();
    expect(bounds).not.toBeNull();
    if (!bounds) throw new Error("Price weight slider is missing its bounds.");
    await page.mouse.move(bounds.x + bounds.width * 0.5, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * 0.01, bounds.y + bounds.height / 2, {
      steps: 12,
    });
    await page.mouse.up();

    await expect(priceWeight).toHaveValue("0");
    await expect(betaRow.locator(".comparison-workspace-best-match")).toContainText("Top pick");
    await expect(alphaRow.locator(".comparison-workspace-best-match")).toHaveCount(0);

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(alphaRow.locator(".comparison-workspace-best-match")).toContainText("Top pick");
    await expect(betaRow.locator(".comparison-workspace-best-match")).toHaveCount(0);

    await page.getByRole("button", { name: "Switch to text" }).click();
    await expect(page.getByRole("group", { name: "View mode" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Price" })).toBeVisible();
    await page.getByRole("button", { name: "Back to comparison workspace" }).click();
    await expect(workspace).toBeVisible();
    await expect(page.getByRole("button", { name: "Switch to text" })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
  });

  test("workspace blends into Sara's surface with readable text at 375px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "true"));
    await page.goto("/comparison-workspace-preview.html");

    const workspace = page.getByTestId("comparison-workspace");
    await expect(workspace).toBeVisible();
    const visualStyle = await workspace.evaluate((element) => ({
      backgroundColor: getComputedStyle(element).backgroundColor,
      borderWidth: getComputedStyle(element).borderTopWidth,
      helperColor: getComputedStyle(
        element.querySelector('[data-testid="comparison-workspace-helper"]')!
      ).color,
    }));
    expect(visualStyle.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(visualStyle.borderWidth).toBe("0px");
    expect(visualStyle.helperColor).not.toBe("rgba(0, 0, 0, 0)");
    const switchButtonStyle = await page
      .getByRole("button", { name: "Switch to text" })
      .evaluate((element) => ({
        borderWidth: getComputedStyle(element).borderTopWidth,
        backgroundColor: getComputedStyle(element).backgroundColor,
        color: getComputedStyle(element).color,
      }));
    expect(switchButtonStyle.borderWidth).toBe("0px");
    expect(switchButtonStyle.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(switchButtonStyle.color).not.toBe("rgba(0, 0, 0, 0)");

    const comparisonTable = page.getByRole("table");
    const tableStyle = await comparisonTable.evaluate((element) => ({
      backgroundColor: getComputedStyle(element).backgroundColor,
      color: getComputedStyle(element).color,
      headerBackground: getComputedStyle(element.querySelector("thead th")!).backgroundColor,
      winnerBackground: getComputedStyle(element.querySelector("tbody tr")!).backgroundColor,
    }));
    // The sticky header and pinned columns need an opaque fill to cover scrolled cells,
    // so the table paints the theme's base surface rather than staying transparent.
    const surfaceBase = await themeTokenValue(
      comparisonTable,
      "--surface-base",
      "background-color"
    );
    expect(tableStyle.backgroundColor).toBe(surfaceBase);
    expect(tableStyle.color).toBe(await themeTokenValue(comparisonTable, "--text-strong", "color"));
    expect(tableStyle.headerBackground).toBe(surfaceBase);
    expect(tableStyle.winnerBackground).toBe(surfaceBase);

    const quietLabelColors = await Promise.all(
      (["--text-strong", "--text-weak", "--color-neutral-800"] as const).map((token) =>
        themeTokenValue(comparisonTable, token, "color")
      )
    );
    for (const badge of [
      page.locator("tbody .comparison-workspace-best-match").first(),
      page.locator("tbody").getByText("Unsourced, estimate").first(),
    ]) {
      const badgeStyle = await badge.evaluate((element) => ({
        borderWidth: getComputedStyle(element).borderTopWidth,
        backgroundColor: getComputedStyle(element).backgroundColor,
        color: getComputedStyle(element).color,
      }));
      expect(badgeStyle.borderWidth).toBe("0px");
      expect(badgeStyle.backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(quietLabelColors).toContain(badgeStyle.color);
    }
    const sortStyle = await page.getByLabel("Sort options").evaluate((element) => ({
      borderWidth: getComputedStyle(element).borderTopWidth,
      backgroundColor: getComputedStyle(element).backgroundColor,
      borderRadius: getComputedStyle(element).borderTopLeftRadius,
    }));
    expect(sortStyle.borderWidth).toBe("1px");
    expect(sortStyle.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(sortStyle.borderRadius).toBe("8px");

    const weightControls = page.getByTestId("comparison-weight-controls");
    const weightControlStyle = await weightControls.evaluate((element) => ({
      gap: getComputedStyle(element).columnGap,
      borderWidth: getComputedStyle(element.firstElementChild!).borderTopWidth,
    }));
    expect(weightControlStyle.gap).toBe("16px");
    expect(weightControlStyle.borderWidth).toBe("0px");

    for (const actionName of ["Undo", "Redo"]) {
      const actionStyle = await page
        .getByRole("button", { name: actionName })
        .evaluate((element) => ({
          borderWidth: getComputedStyle(element).borderTopWidth,
          iconCount: element.querySelectorAll("svg").length,
        }));
      expect(actionStyle.borderWidth).toBe("0px");
      expect(actionStyle.iconCount).toBe(1);
    }

    const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(documentWidth).toBeLessThanOrEqual(375);
  });

  test("every comparison sort option applies its requested ordering", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "true"));
    await page.goto("/comparison-workspace-preview.html");

    const sortTrigger = page.getByRole("button", { name: "Sort options" });
    const firstOption = () => page.locator("tbody tr").first().locator("th[scope='row']");
    const selectSortOption = async (label: string) => {
      await sortTrigger.click();
      await page
        .getByRole("listbox", { name: "Sort options" })
        .getByRole("option", { name: label })
        .click();
    };

    await selectSortOption("Price: highest first");
    await expect(sortTrigger).toContainText("Price: highest first");
    await expect(firstOption()).toContainText("Beta");
    await selectSortOption("Price: lowest first");
    await expect(sortTrigger).toContainText("Price: lowest first");
    await expect(firstOption()).toContainText("Alpha");
    await selectSortOption("Quality: highest first");
    await expect(sortTrigger).toContainText("Quality: highest first");
    await expect(firstOption()).toContainText("Beta");
    await selectSortOption("Quality: lowest first");
    await expect(sortTrigger).toContainText("Quality: lowest first");
    await expect(firstOption()).toContainText("Alpha");
    await selectSortOption("Best match");
    await expect(sortTrigger).toContainText("Best match");
    await expect(firstOption()).toContainText("Alpha");
  });

  test("Open Intelligent UI follow-up pattern charts grounded comparison scores", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "true"));
    await page.goto("/comparison-workspace-preview.html");

    const viewGroup = page.getByRole("group", { name: "Comparison view" });
    await expect(viewGroup).toBeVisible();
    await viewGroup.getByRole("button", { name: "Chart" }).click();
    const chart = page.getByTestId("comparison-score-chart");
    await expect(chart).toBeVisible();
    await expect(chart).toContainText("Model-assigned estimates from 1 to 10");
    await expect(chart.getByRole("img", { name: "Estimated scores by option" })).toBeVisible();
    await expect(chart.getByRole("button", { name: "Copy chart data" })).toBeVisible();
    const chartTypeGroup = chart.getByRole("group", { name: "Chart type" });
    await expect(chartTypeGroup).toBeVisible();
    await chartTypeGroup.getByRole("button", { name: "Line" }).click();
    await expect(chartTypeGroup.getByRole("button", { name: "Line" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await chartTypeGroup.getByRole("button", { name: "Bar" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375
    );
    await chart.screenshot({
      path: "test-results/intelligent-ui-openintelligentui-chart-mobile.png",
    });
    await page.screenshot({
      path: "test-results/intelligent-ui-openintelligentui-chat-mobile.png",
    });
  });

  test("shadcn AI Elements questionnaire pattern submits a selected clarification to Sara", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "true"));
    await page.goto("/intelligent-ui-chat-preview.html?case=questionnaire");

    const question = page.getByRole("region", { name: "Clarifying question" });
    await expect(question).toBeVisible();
    await question.screenshot({
      path: "test-results/intelligent-ui-ai-elements-questionnaire-mobile.png",
    });
    const choice = question.getByRole("button", { name: "Easier maintenance" });
    await choice.click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    await question.getByRole("button", { name: "Continue with this answer" }).click();
    await expect(
      page.getByText(/Sent to Sara: What matters most for your project\?/)
    ).toContainText("What matters most for your project? Answer: Easier maintenance");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375
    );
  });

  test("stale legacy localStorage opt-out is cleared and still renders comparison workspace", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "false"));
    await page.goto("/comparison-workspace-preview.html");

    await expect(page.getByTestId("comparison-workspace")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("intelligent_ui_v1"))).toBeNull();
  });

  test("reopening saved comparison ignores stale legacy localStorage opt-out", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/intelligent-ui-chat-preview.html?case=workspace");
    await expect(page.getByTestId("comparison-workspace")).toBeVisible();

    await page.evaluate(() => localStorage.setItem("intelligent_ui_v1", "false"));
    await page.reload();
    await expect(page.getByTestId("comparison-workspace")).toBeVisible();
    await expect(page.getByText("A useful comparison follows.")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("intelligent_ui_v1"))).toBeNull();
  });

  test("near-miss wording stays in the readable text response", async ({ page }) => {
    await page.goto("/intelligent-ui-chat-preview.html?case=near-miss");
    await expect(page.getByText("Explain whether to use TCP or UDP historically.")).toBeVisible();
    await expect(page.getByTestId("comparison-workspace")).toHaveCount(0);
  });

  test("incomplete inline Markdown stays formatted during streaming without changing stored text", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/intelligent-ui-chat-preview.html?case=streaming-markdown");
    const response = page.locator(
      '[data-message-id="assistant-preview"] .assistant-response-content'
    );
    await expect(response.locator("strong")).toHaveText("formatting readable as the reply streams");
    await expect(response).toContainText("Sara keeps formatting readable as the reply streams");
    await page.screenshot({ path: "test-results/intelligent-ui-streamdown-mobile.png" });
  });

  test("invalid visual shows an error and keeps surrounding answer text", async ({ page }) => {
    await page.goto("/intelligent-ui-chat-preview.html?case=invalid");
    await expect(page.getByRole("alert", { name: "Visualization error" })).toBeVisible();
    await expect(page.getByText("The answer text remains visible.")).toBeVisible();
    await expect(page.getByText("This conclusion needs more data.")).toBeVisible();
  });

  test("comparison visuals render when their prose recommendation discusses multiple options", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1720, height: 1090 });
    const payload = {
      type: "comparison_table",
      title: "Electric scooter comparison",
      columns: [{ key: "range", header: "Range" }],
      rows: [
        { criterion: "Ather Rizta", range: "123 km" },
        { criterion: "TVS iQube", range: "100 km" },
        { criterion: "Bajaj Chetak", range: "110 km" },
      ],
      criteria: [{ id: "range", name: "Range", weight: 5, direction: "higher" }],
      cells: [
        { optionId: "Ather Rizta", criterionId: "range", value: "123 km", score: 8 },
        { optionId: "TVS iQube", criterionId: "range", value: "100 km", score: 6 },
        { optionId: "Bajaj Chetak", criterionId: "range", value: "110 km", score: 7 },
      ],
      recommendation:
        "Choose the Ather Rizta for safety, or TVS iQube or Bajaj Chetak for warranty value.",
    };
    const content = [
      "Specialist research is ready.",
      "```sara-ui:table",
      JSON.stringify(payload),
      "```",
      "Recommendation: choose the Ather Rizta for its safety features.",
    ].join("\n\n");
    await page.addInitScript((value) => {
      localStorage.setItem("intelligent_ui_full_trace_content", value);
    }, content);
    await page.goto("/intelligent-ui-chat-preview.html");

    const workspace = page.getByTestId("comparison-workspace");
    await expect(workspace).toBeVisible();
    await expect(page.getByRole("alert", { name: "Visualization error" })).toHaveCount(0);
    await expect(page.getByText("Specialist research is ready.")).toBeVisible();
    await expect(
      page.getByText("Recommendation: choose the Ather Rizta for its safety features.")
    ).toBeVisible();
    await page.screenshot({ path: "test-results/intelligent-ui-prose-recommendation.png" });
  });

  test("composite research renders typed text blocks when the model uses content aliases", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1720, height: 1090 });
    const payload = {
      type: "composite",
      title: "Scooter recommendation",
      blocks: [
        {
          kind: "text",
          title: "Recommendation",
          content:
            "Ather Rizta is the top choice for active safety and everyday storage on a city commute.",
        },
        {
          kind: "text",
          title: "Trade-offs by Model",
          summary:
            "TVS iQube offers a longer warranty, while Bajaj Chetak emphasizes its metal body and entry price.",
        },
      ],
    };
    const content = [
      "Specialist research is ready.",
      "```sara-ui:composite",
      JSON.stringify(payload),
      "```",
    ].join("\n\n");
    await page.addInitScript((value) => {
      localStorage.setItem("intelligent_ui_full_trace_content", value);
    }, content);
    await page.goto("/intelligent-ui-chat-preview.html");

    const presentation = page.getByRole("article", { name: "Scooter recommendation" });
    await expect(presentation).toBeVisible();
    await expect(page.getByRole("alert", { name: "Visualization error" })).toHaveCount(0);
    await expect(presentation.getByText("Ather Rizta is the top choice")).toBeVisible();
    await expect(presentation.getByText("TVS iQube offers a longer warranty")).toBeVisible();
    await page.screenshot({ path: "test-results/intelligent-ui-composite-recovery.png" });
  });

  test("composite generative UI keeps Sara's editorial style and fits a mobile chat", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/intelligent-ui-chat-preview.html?case=composite");

    const presentation = page.getByRole("article", { name: "How an async request completes" });
    await expect(presentation).toBeVisible();
    await expect(page.getByText("Intro text stays with Sara's visual answer.")).toBeVisible();
    await expect(page.getByText("Closing text remains visible.")).toBeVisible();
    await expect(presentation.locator('[data-presentation-block="text"]')).toBeVisible();
    await expect(presentation.locator('[data-presentation-block="callout"]')).toBeVisible();
    await expect(presentation.locator('[data-presentation-block="steps"]')).toBeVisible();
    const diagram = presentation.locator('[data-presentation-block="diagram"]');
    await expect(diagram).toBeVisible();
    await expect(diagram.getByRole("group", { name: /Send request/ })).toBeVisible();
    await expect(
      diagram.getByRole("button", { name: "Ask Sara to explain Send request" })
    ).toBeVisible();
    await expect(diagram.getByRole("group", { name: /Handle result/ })).toBeVisible();
    await expect(diagram.getByRole("button", { name: "Zoom in" })).toBeVisible();
    await expect(diagram.getByRole("button", { name: "Zoom out" })).toBeVisible();
    const firstConcept = diagram.getByRole("group", { name: /Send request/ });
    const initialConceptWidth = await firstConcept.evaluate(
      (element) => element.getBoundingClientRect().width
    );
    await diagram.getByRole("button", { name: "Zoom in" }).click();
    await expect
      .poll(() => firstConcept.evaluate((element) => element.getBoundingClientRect().width))
      .toBeGreaterThan(initialConceptWidth + 3);
    await diagram.getByRole("button", { name: "Zoom out" }).click();
    await diagram.getByRole("button", { name: "Fit diagram" }).click();
    await expect(diagram.getByText("Pan to explore · Tab to focus a concept")).toBeVisible();
    const controlsInset = await diagram.evaluate((element) => {
      const controls = element.querySelector('[aria-label="Diagram controls"]')!;
      const fitButton = controls.querySelector('[aria-label="Fit diagram"]')!;
      return element.getBoundingClientRect().right - fitButton.getBoundingClientRect().right;
    });
    expect(controlsInset).toBeGreaterThanOrEqual(8);
    const controlsCenterOffset = await diagram.evaluate((element) => {
      const controls = element.querySelector('[aria-label="Diagram controls"]')!;
      const canvas = element.querySelector('[aria-label="Interactive diagram canvas"]')!;
      const buttons = controls.querySelectorAll("button");
      const firstButton = buttons[0]!.getBoundingClientRect();
      const lastButton = buttons[buttons.length - 1]!.getBoundingClientRect();
      const canvasBounds = canvas.getBoundingClientRect();
      return Math.abs(
        firstButton.left +
          (lastButton.right - firstButton.left) / 2 -
          (canvasBounds.left + canvasBounds.width / 2)
      );
    });
    expect(controlsCenterOffset).toBeLessThan(16);
    const nodesFitCanvas = await diagram.evaluate((element) => {
      const canvas = element.querySelector('[aria-label="Interactive diagram canvas"]')!;
      const bounds = canvas.getBoundingClientRect();
      return [...canvas.querySelectorAll(".react-flow__node")].every((node) => {
        const rect = node.getBoundingClientRect();
        return (
          rect.left >= bounds.left &&
          rect.right <= bounds.right &&
          rect.top >= bounds.top &&
          rect.bottom <= bounds.bottom
        );
      });
    });
    expect(nodesFitCanvas).toBe(true);
    const nodeDescriptionsOutsideCards = await diagram.evaluate((element) => {
      const canvas = element.querySelector('[aria-label="Interactive diagram canvas"]')!;
      return [...canvas.querySelectorAll(".react-flow__node [role='group']")].flatMap((node) => {
        const paragraphs = node.querySelectorAll("p");
        const detail = paragraphs[1];
        if (!detail) return [];
        const nodeBounds = node.getBoundingClientRect();
        const detailBounds = detail.getBoundingClientRect();
        return detailBounds.top >= nodeBounds.top && detailBounds.bottom <= nodeBounds.bottom - 4
          ? []
          : [
              {
                label: node.getAttribute("aria-label"),
                nodeBounds: nodeBounds.toJSON(),
                detailBounds: detailBounds.toJSON(),
              },
            ];
      });
    });
    expect(nodeDescriptionsOutsideCards).toEqual([]);

    const visualMetrics = await presentation.evaluate((element) => {
      const heading = element.querySelector("h2")!;
      const callout = element.querySelector('[data-presentation-block="callout"]')!;
      const steps = element.querySelector('[data-presentation-block="steps"]')!;
      const orderedList = steps.querySelector("ol")!;
      const stepCard = orderedList.querySelector("li")!;
      const articleStyle = getComputedStyle(element);
      const parentStyle = getComputedStyle(element.parentElement!);
      const headingStyle = getComputedStyle(heading);
      const calloutStyle = getComputedStyle(callout);
      const stepCardStyle = getComputedStyle(stepCard);
      return {
        width: element.getBoundingClientRect().width,
        borderWidth: articleStyle.borderTopWidth,
        borderColor: articleStyle.borderTopColor,
        opacity: articleStyle.opacity,
        parentOpacity: parentStyle.opacity,
        titleFont: headingStyle.fontFamily,
        titleColor: headingStyle.color,
        calloutColor: calloutStyle.color,
        calloutBackground: calloutStyle.backgroundColor,
        stepCardBackground: stepCardStyle.backgroundColor,
        stepHeadingLeft: steps.querySelector("h3")!.getBoundingClientRect().left,
        stepCardLeft: stepCard.getBoundingClientRect().left,
      };
    });
    expect(visualMetrics.width).toBeLessThanOrEqual(375);
    // Composite cards are framed by a hairline in the theme's weak border token.
    expect(visualMetrics.borderWidth).toBe("1px");
    expect(visualMetrics.borderColor).toBe(
      await themeTokenValue(presentation, "--border-weak", "border-top-color")
    );
    expect(visualMetrics.titleFont.toLowerCase()).toContain("serif");
    expect(visualMetrics.titleColor).not.toBe("rgb(0, 0, 0)");
    expect(visualMetrics.calloutColor).not.toBe("rgb(0, 0, 0)");
    // Callouts carry a faint tone tint that lets Sara's surface show through, not an opaque fill.
    const calloutTintAlpha = Number(
      /,\s*([\d.]+)\)$/.exec(visualMetrics.calloutBackground)?.[1] ?? Number.NaN
    );
    expect(calloutTintAlpha).toBeGreaterThan(0);
    expect(calloutTintAlpha).toBeLessThanOrEqual(0.12);
    expect(visualMetrics.stepCardBackground).not.toBe("rgb(255, 255, 255)");
    expect(Math.abs(visualMetrics.stepCardLeft - visualMetrics.stepHeadingLeft)).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375
    );
    const messageLog = page.getByRole("log", { name: "Chat messages" });
    const secondStepDescription = presentation
      .locator('[data-presentation-block="steps"] li')
      .nth(1)
      .locator("p");
    await messageLog.evaluate((element) => {
      element.scrollTop = 0;
      element.dispatchEvent(new Event("scroll"));
    });
    const jumpToLatest = page.getByRole("button", { name: "Jump to latest message" });
    await expect(jumpToLatest).toBeVisible();
    const jumpButtonBounds = await jumpToLatest.boundingBox();
    const secondStepDescriptionBounds = await secondStepDescription.boundingBox();
    expect(jumpButtonBounds).not.toBeNull();
    expect(secondStepDescriptionBounds).not.toBeNull();
    expect(jumpButtonBounds!.x + jumpButtonBounds!.width).toBeLessThanOrEqual(
      await page.evaluate(() => document.documentElement.clientWidth)
    );
    expect(
      jumpButtonBounds!.x < secondStepDescriptionBounds!.x + secondStepDescriptionBounds!.width &&
        jumpButtonBounds!.x + jumpButtonBounds!.width > secondStepDescriptionBounds!.x &&
        jumpButtonBounds!.y <
          secondStepDescriptionBounds!.y + secondStepDescriptionBounds!.height &&
        jumpButtonBounds!.y + jumpButtonBounds!.height > secondStepDescriptionBounds!.y
    ).toBe(false);
    await page.setViewportSize({ width: 375, height: 1024 });
    await presentation.scrollIntoViewIfNeeded();
    await presentation.screenshot({ path: "test-results/intelligent-ui-composite-card.png" });
    await page.screenshot({ path: "test-results/intelligent-ui-composite-mobile.png" });
    await diagram.screenshot({ path: "test-results/intelligent-ui-reactflow-diagram-mobile.png" });
  });

  test("A2UI surface uses Sara's native design and fits a mobile chat", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/intelligent-ui-chat-preview.html?case=a2ui");

    const presentation = page.getByRole("article", { name: "How a web request travels" });
    await expect(presentation).toBeVisible();
    await expect(page.getByText("A short introduction stays readable.")).toBeVisible();
    await expect(page.getByText("The closing explanation stays beside the visual.")).toBeVisible();
    await expect(presentation.locator('[data-presentation-block="steps"]')).toBeVisible();
    await expect(presentation.locator('[data-presentation-block="callout"]')).toBeVisible();
    await expect(presentation.locator('[data-presentation-block="text"]')).toBeVisible();

    const metrics = await presentation.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      border: getComputedStyle(element).borderTopWidth,
      borderColor: getComputedStyle(element).borderTopColor,
      titleFont: getComputedStyle(element.querySelector("h2")!).fontFamily,
      background: getComputedStyle(element).backgroundColor,
    }));
    expect(metrics.width).toBeLessThanOrEqual(375);
    // Same card frame as composite presentations: a hairline in the theme's weak border token.
    expect(metrics.border).toBe("1px");
    expect(metrics.borderColor).toBe(
      await themeTokenValue(presentation, "--border-weak", "border-top-color")
    );
    expect(metrics.titleFont.toLowerCase()).toContain("serif");
    expect(metrics.background).toBe("rgba(0, 0, 0, 0)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375
    );
    await presentation.screenshot({ path: "test-results/intelligent-ui-a2ui-mobile.png" });
  });

  test("Ripple calculator stays local, recomputes inputs, and uses Sara's mobile surface", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/intelligent-ui-chat-preview.html?case=ripple");
    const calculator = page.getByRole("region", { name: "Discount calculator" });
    await expect(calculator).toBeVisible();
    await expect(page.getByText("18", { exact: true })).toBeVisible();
    await page.getByRole("spinbutton", { name: "Price" }).fill("200");
    await expect(page.getByText("30", { exact: true })).toBeVisible();
    await page.getByRole("spinbutton", { name: "Discount (%)" }).fill("101");
    await expect(page.getByText("Enter values within the shown ranges.")).toBeVisible();
    await page.getByRole("spinbutton", { name: "Discount (%)" }).fill("15");
    const metrics = await calculator.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      titleFont: getComputedStyle(element.querySelector("h2")!).fontFamily,
      borderWidth: getComputedStyle(element).borderTopWidth,
      overflow: element.scrollWidth > element.clientWidth,
    }));
    expect(metrics.width).toBeLessThanOrEqual(375);
    expect(metrics.titleFont.toLowerCase()).toContain("serif");
    expect(metrics.borderWidth).toBe("0px");
    expect(metrics.overflow).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375
    );
    await calculator.screenshot({
      path: "test-results/intelligent-ui-ripple-calculator-mobile.png",
    });
    await page.screenshot({ path: "test-results/intelligent-ui-ripple-chat-mobile.png" });
    await page.reload();
    await expect(page.getByRole("spinbutton", { name: "Price" })).toHaveValue("200");
    await expect(page.getByText("30", { exact: true })).toBeVisible();

    await page.goto("/intelligent-ui-chat-preview.html?case=ripple&conversation=other-chat");
    await expect(page.getByRole("spinbutton", { name: "Price" })).toHaveValue("120");
    await expect(page.getByText("18", { exact: true })).toBeVisible();

    await page.goto("/intelligent-ui-chat-preview.html?case=ripple");
    await expect(page.getByRole("spinbutton", { name: "Price" })).toHaveValue("200");
    await expect(page.getByRole("button", { name: "Copy calculation result" })).toBeVisible();
    const resetButton = page.getByRole("button", { name: "Reset calculator inputs" });
    await expect(resetButton).toBeEnabled();
    await resetButton.click();
    await expect(page.getByText("18", { exact: true })).toBeVisible();
    await expect(resetButton).toBeDisabled();
  });

  test("project planning simulator keeps slider and numeric inputs synchronized at mobile width", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/intelligent-ui-chat-preview.html?case=project-planning");

    const calculator = page.getByRole("region", { name: "Project timeline and capacity" });
    await expect(calculator).toBeVisible();
    await expect(calculator.getByText("Effort is measured in person-days.")).toBeVisible();
    await expect(calculator.getByText("Estimated duration (weeks)")).toBeVisible();
    await expect(page.getByText("4", { exact: true })).toBeVisible();
    const desktopDimensions = await calculator.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
    }));
    expect(desktopDimensions.width).toBeLessThanOrEqual(1440);
    expect(desktopDimensions.scrollWidth - desktopDimensions.clientWidth).toBeLessThanOrEqual(1);
    expect(desktopDimensions.documentWidth).toBeLessThanOrEqual(1440);
    await calculator.screenshot({
      path: "test-results/intelligent-ui-project-planning-desktop.png",
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.reload();

    await expect(calculator).toBeVisible();
    await expect(calculator.getByText("Effort is measured in person-days.")).toBeVisible();
    await expect(calculator.getByText("Team capacity stays steady each week.")).toBeVisible();
    await expect(
      calculator.getByText(
        "Work is treated as sequential; dependencies and calendar time are not modeled."
      )
    ).toBeVisible();
    await expect(calculator.getByText("Estimated duration (weeks)")).toBeVisible();
    await expect(page.getByText("4", { exact: true })).toBeVisible();

    const effortSlider = calculator.getByRole("slider", {
      name: "Estimated effort (person-days) slider",
    });
    const effortInput = calculator.getByRole("spinbutton", {
      name: "Estimated effort (person-days) value",
    });
    await expect(effortSlider).toHaveValue("40");
    await expect(effortInput).toHaveValue("40");

    await effortSlider.focus();
    await effortSlider.press("ArrowRight");
    await expect(effortSlider).toHaveValue("50");
    await expect(effortInput).toHaveValue("50");
    await expect(page.getByText("5", { exact: true })).toBeVisible();

    await effortInput.fill("80");
    await expect(effortSlider).toHaveValue("80");
    await expect(page.getByText("8", { exact: true })).toBeVisible();
    const capacityInput = calculator.getByRole("spinbutton", {
      name: "Team capacity (person-days per week) value",
    });
    await capacityInput.fill("5");
    await expect(
      calculator.getByRole("slider", { name: "Team capacity (person-days per week) slider" })
    ).toHaveValue("5");
    await expect(page.getByText("16", { exact: true })).toBeVisible();

    const dimensions = await calculator.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
    }));
    expect(dimensions.width).toBeLessThanOrEqual(375);
    expect(dimensions.scrollWidth - dimensions.clientWidth).toBeLessThanOrEqual(1);
    expect(dimensions.documentWidth).toBeLessThanOrEqual(375);
    await calculator.screenshot({
      path: "test-results/intelligent-ui-project-planning-mobile.png",
    });
  });

  test("decision guide preserves answers, shows selected trade-offs, and submits only on Continue", async ({
    page,
  }) => {
    const checkOverflow = async (
      guide: ReturnType<typeof page.getByRole>,
      viewportWidth: number
    ) => {
      const dimensions = await guide.evaluate((element) => ({
        width: element.getBoundingClientRect().width,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
      }));
      expect(dimensions.width).toBeLessThanOrEqual(viewportWidth);
      expect(dimensions.scrollWidth - dimensions.clientWidth).toBeLessThanOrEqual(1);
      expect(dimensions.documentWidth).toBeLessThanOrEqual(viewportWidth);
    };

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/intelligent-ui-chat-preview.html?case=decision-guide");
    let guide = page.getByRole("region", { name: "Choose a delivery approach" });
    const next = guide.getByRole("button", { name: "Next" });
    await expect(guide).toBeVisible();
    await expect(next).toBeDisabled();
    await guide.getByRole("button", { name: "Fixed date" }).click();
    await expect(guide.getByText("Less buffer for changes.")).toBeVisible();
    await expect(guide.getByText("Added capacity can protect the date.")).toBeVisible();
    await expect(guide.getByText("More room to sequence work.")).toHaveCount(0);
    await next.click();
    await expect(guide.getByText("How much team capacity is available each week?")).toBeVisible();
    await expect(guide.getByRole("button", { name: "Review trade-offs" })).toBeDisabled();
    await guide.getByRole("button", { name: "Capacity is constrained" }).click();
    await expect(guide.getByText("Temporary help can cover the capacity gap.")).toBeVisible();
    await guide.getByRole("button", { name: "Back" }).click();
    const fixedDate = guide.getByRole("button", { name: "Fixed date" });
    await expect(fixedDate).toHaveAttribute("aria-pressed", "true");
    await expect(guide.getByRole("button", { name: "Next" })).toBeEnabled();
    await guide.getByRole("button", { name: "Next" }).click();
    const constrainedCapacity = guide.getByRole("button", { name: "Capacity is constrained" });
    await expect(constrainedCapacity).toHaveAttribute("aria-pressed", "true");
    await guide.getByRole("button", { name: "Review trade-offs" }).click();
    await expect(guide.getByText("Trade-offs from your answers")).toBeVisible();
    await expect(
      guide.getByRole("region", { name: "Core team", exact: true }).getByRole("heading", {
        name: "Core team",
      })
    ).toBeVisible();
    await expect(
      guide
        .getByRole("region", { name: "Add short-term support", exact: true })
        .getByRole("heading", { name: "Add short-term support" })
    ).toBeVisible();
    await expect(guide.getByText("Less buffer for changes.")).toBeVisible();
    await expect(guide.getByText("Temporary help can cover the capacity gap.")).toBeVisible();
    await expect(guide.getByText("More room to sequence work.")).toHaveCount(0);
    await checkOverflow(guide, 1440);
    await guide.screenshot({ path: "test-results/intelligent-ui-decision-guide-desktop.png" });
    await guide.getByRole("button", { name: "Continue with these answers" }).click();
    const desktopSubmission = page.locator('p[role="status"]');
    await expect(desktopSubmission).toContainText("Decision guide answers:");
    await expect(desktopSubmission).toContainText("A: Fixed date");
    await expect(desktopSubmission).toContainText("A: Capacity is constrained");

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(
      "/intelligent-ui-chat-preview.html?case=decision-guide&conversation=decision-guide-mobile"
    );
    guide = page.getByRole("region", { name: "Choose a delivery approach" });
    await expect(guide).toBeVisible();
    await expect(guide.getByRole("button", { name: "Next" })).toBeDisabled();
    await guide.getByRole("button", { name: "Fixed date" }).click();
    await guide.getByRole("button", { name: "Next" }).click();
    await guide.getByRole("button", { name: "Capacity is constrained" }).click();
    await guide.getByRole("button", { name: "Review trade-offs" }).click();
    await expect(guide.getByText("Trade-offs from your answers")).toBeVisible();
    await expect(guide.getByText("Added capacity can protect the date.")).toBeVisible();
    await checkOverflow(guide, 375);
    const continueButton = guide.getByRole("button", { name: "Continue with these answers" });
    // Back and Continue share one footer row. Read both in one frame: the log may still be
    // scrolling to follow the trade-offs that just rendered.
    const [backTop, continueTop] = await guide
      .getByRole("navigation", { name: "Decision guide steps" })
      .evaluate((nav) =>
        Array.from(nav.querySelectorAll("button"), (button) => button.getBoundingClientRect().top)
      );
    expect(continueTop).toBe(backTop);
    const messageLog = page.getByRole("log", { name: "Chat messages" });
    const jumpToLatest = page.getByRole("button", { name: "Jump to latest message" });
    // The worst case below needs a log taller than the screen.
    expect(
      await messageLog.evaluate((element) => element.scrollHeight - element.clientHeight)
    ).toBeGreaterThan(120);
    // Scroll up the way a reader does: a wheel turn stops auto-follow. A bare scrollTop
    // write is ignored when it lands while the log is still following its own growth.
    await messageLog.hover();
    await page.mouse.wheel(0, -2000);
    await expect(jumpToLatest).toBeVisible();
    await expect.poll(() => messageLog.evaluate((element) => element.scrollTop)).toBe(0);
    // Worst case for the bottom-centered phone jump control: Continue resting on the
    // log's bottom edge while the reader is still scrolled away from the latest message.
    await continueButton.evaluate((button) => {
      const log = button.closest('[role="log"]')!;
      log.scrollTop += button.getBoundingClientRect().bottom - log.getBoundingClientRect().bottom;
      log.dispatchEvent(new Event("scroll"));
    });
    await expect(jumpToLatest).toBeVisible();
    // Continue sits right of the bottom-centered control, so no part of it is covered.
    const continueRect = (await continueButton.boundingBox())!;
    const jumpRect = (await jumpToLatest.boundingBox())!;
    expect(continueRect.x).toBeGreaterThanOrEqual(jumpRect.x + jumpRect.width);
    const tapReachesContinue = await continueButton.evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      const hit = document.elementFromPoint(
        bounds.left + bounds.width / 2,
        bounds.top + bounds.height / 2
      );
      return hit !== null && button.contains(hit);
    });
    expect(tapReachesContinue).toBe(true);
    await guide.screenshot({ path: "test-results/intelligent-ui-decision-guide-mobile.png" });
    await continueButton.click();
    const mobileSubmission = page.locator('p[role="status"]');
    await expect(mobileSubmission).toContainText("A: Fixed date");
    await expect(mobileSubmission).toContainText("A: Capacity is constrained");
  });

  test("unsupported A2UI components show a visual error and keep adjacent text", async ({
    page,
  }) => {
    await page.goto("/intelligent-ui-chat-preview.html?case=a2ui-invalid");
    await expect(page.getByRole("alert", { name: "Visualization error" })).toBeVisible();
    await expect(page.getByText("Intro remains.")).toBeVisible();
    await expect(page.getByText("Closing note remains.")).toBeVisible();
  });

  test("task plans persist within a saved chat and stay isolated across conversations", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/intelligent-ui-chat-preview.html?case=plan");

    const plan = page.locator('[data-presentation-block="plan"]');
    const firstStep = page.getByRole("checkbox", { name: "Complete: Define the goal" });
    const secondStep = page.getByRole("checkbox", { name: "Complete: Review the work" });
    const progress = plan.getByRole("status");
    await expect(firstStep).toBeVisible();
    await expect(firstStep).toHaveAttribute("type", "checkbox");
    await expect(progress).toBeVisible();
    await page.screenshot({
      path: "test-results/intelligent-ui-task-plan-mobile.png",
      fullPage: true,
    });

    await firstStep.focus();
    await page.keyboard.press("Space");
    await expect(firstStep).toBeChecked();
    await expect(progress).toContainText("1 of 2 complete");

    await secondStep.click();
    await expect(secondStep).toBeChecked();
    await expect(progress).toContainText("2 of 2 complete");

    await firstStep.click();
    await expect(firstStep).not.toBeChecked();
    await expect(progress).toContainText("1 of 2 complete");

    await page.reload();
    await expect(
      page.getByRole("checkbox", { name: "Complete: Define the goal" })
    ).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Complete: Review the work" })).toBeChecked();
    await expect(
      page.locator('[data-presentation-block="plan"]').getByRole("status")
    ).toContainText("1 of 2 complete");

    await page.goto("/intelligent-ui-chat-preview.html?case=plan&conversation=other-chat");
    await expect(
      page.getByRole("checkbox", { name: "Complete: Define the goal" })
    ).not.toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: "Complete: Review the work" })
    ).not.toBeChecked();
    await expect(
      page.locator('[data-presentation-block="plan"]').getByRole("status")
    ).toContainText("0 of 2 complete");

    await page.goto("/intelligent-ui-chat-preview.html?case=plan&user=other-user");
    await expect(
      page.getByRole("checkbox", { name: "Complete: Review the work" })
    ).not.toBeChecked();

    await page.goto("/intelligent-ui-chat-preview.html?case=plan&conversation=chat-temporary");
    await page.getByRole("checkbox", { name: "Complete: Define the goal" }).check();
    await page.reload();
    await expect(
      page.getByRole("checkbox", { name: "Complete: Define the goal" })
    ).not.toBeChecked();
  });

  test("Retry uses the mocked chat endpoint and renders its response", async ({ page }) => {
    await page.route("**/api/chat/stream", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ content: "Retry completed with a readable answer." }),
      });
    });
    await page.goto("/intelligent-ui-chat-preview.html?case=invalid");
    await page.getByRole("button", { name: "Retry response" }).click();
    await expect(page.getByText("Retry completed with a readable answer.")).toBeVisible();
    await expect(page.getByRole("alert", { name: "Visualization error" })).toHaveCount(0);
  });

  test("workspace switches back to the readable table", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "true"));
    await page.goto("/intelligent-ui-chat-preview.html?case=workspace");
    await expect(page.getByTestId("comparison-workspace")).toBeVisible();
    await page.getByRole("button", { name: "Switch to text" }).click();
    await expect(page.getByRole("group", { name: "View mode" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Course choice" })).toBeVisible();
  });

  test("full provider-to-reopen trace supports workspace, near-miss, and plain fallback", async ({
    page,
  }) => {
    const valid = runFullTraceFixture("valid");
    expect(valid.requestCount).toBe(1);
    expect(valid.upstreamModelPath).toContain("/models/gemini-3.8-flash:generateContent");
    expect(valid.adaptivePrompt).toBe(true);
    expect(valid.content).toContain("sara-ui:table");

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/intelligent-ui-chat-preview.html?case=trace");
    await page.evaluate((content) => {
      localStorage.setItem("intelligent_ui_v1", "true");
      localStorage.setItem("intelligent_ui_full_trace_content", content);
    }, valid.content);
    await page.reload();

    const workspace = page.getByTestId("comparison-workspace");
    await expect(workspace).toBeVisible();
    const alphaRow = page.getByRole("row", { name: /Alpha/ });
    const betaRow = page.getByRole("row", { name: /Beta/ });
    await expect(alphaRow.locator(".comparison-workspace-best-match")).toContainText("Top pick");
    const priceWeight = page.getByRole("slider", { name: "Price weight" });
    await priceWeight.focus();
    await priceWeight.press("Home");
    await expect(priceWeight).toHaveValue("0");
    await expect(betaRow.locator(".comparison-workspace-best-match")).toContainText("Top pick");
    await expect(alphaRow.locator(".comparison-workspace-best-match")).toHaveCount(0);
    await page.getByRole("button", { name: "Switch to text" }).click();
    await expect(page.getByRole("group", { name: "View mode" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Course choice" })).toBeVisible();

    const sourced = runFullTraceFixture("sourced");
    expect(sourced.content).toContain('"confidence":"high"');
    await page.evaluate((content) => {
      localStorage.setItem("intelligent_ui_full_trace_content", content);
    }, sourced.content);
    await page.reload();
    await expect(
      page.getByRole("link", { name: "Fixture supplied source" }).first()
    ).toHaveAttribute("href", "https://www.tosara.in/");

    const nearMiss = runFullTraceFixture("near-miss");
    expect(nearMiss.content).toContain("TCP and UDP developed");
    expect(nearMiss.content).not.toContain("sara-ui:table");
    await page.evaluate((content) => {
      localStorage.setItem("intelligent_ui_full_trace_content", content);
    }, nearMiss.content);
    await page.reload();
    await expect(page.getByTestId("comparison-workspace")).toHaveCount(0);
    await expect(
      page.getByText("TCP and UDP developed for different networking needs over time.")
    ).toBeVisible();

    const alwaysInvalid = runFullTraceFixture("always-invalid");
    expect(alwaysInvalid.content).toContain("Visual could not be rendered");
    expect(alwaysInvalid.content).not.toContain("```sara-ui:table\n");
    await page.evaluate((content) => {
      localStorage.setItem("intelligent_ui_full_trace_content", content);
    }, alwaysInvalid.content);
    await page.reload();
    await expect(page.getByTestId("comparison-workspace")).toHaveCount(0);
    await expect(page.getByText(/Visual could not be rendered/)).toBeVisible();
  });

  test("Read aloud control toggles playback via keyboard at 375px without auto-starting", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => {
      (window as unknown as { __spoken?: string[]; __cancelled?: number }).__spoken = [];
      (window as unknown as { __spoken?: string[]; __cancelled?: number }).__cancelled = 0;
      (
        window as unknown as {
          SpeechSynthesisUtterance: new (text: string) => {
            text: string;
            onend: (() => void) | null;
            onerror: (() => void) | null;
          };
        }
      ).SpeechSynthesisUtterance = function (
        this: { text: string; onend: (() => void) | null; onerror: (() => void) | null },
        text: string
      ) {
        this.text = text;
        this.onend = null;
        this.onerror = null;
      } as unknown as new (text: string) => {
        text: string;
        onend: (() => void) | null;
        onerror: (() => void) | null;
      };
      Object.defineProperty(window, "speechSynthesis", {
        configurable: true,
        value: {
          speak(utterance: { text: string }) {
            (window as unknown as { __spoken: string[] }).__spoken.push(utterance.text);
          },
          cancel() {
            (window as unknown as { __cancelled: number }).__cancelled += 1;
          },
        },
      });
    });

    await page.goto("/intelligent-ui-chat-preview.html?case=composite");
    const control = page.getByTestId("speech-playback-control");
    await expect(control).toBeVisible();
    const button = control.getByRole("button", { name: "Read aloud" });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    expect(
      await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)
    ).toBe(0);

    await button.focus();
    await page.keyboard.press("Enter");
    const stopButton = control.getByRole("button", { name: "Stop reading" });
    await expect(stopButton).toHaveAttribute("aria-pressed", "true");
    expect(
      await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)
    ).toBe(1);

    await stopButton.click();
    await expect(control.getByRole("button", { name: "Read aloud" })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375
    );
  });

  test("composite, ripple calculator, and Read aloud remain readable at 375px in dark mode", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ colorScheme: "dark" });

    for (const previewCase of ["composite", "ripple"] as const) {
      await page.goto(`/intelligent-ui-chat-preview.html?case=${previewCase}`);
      await expect(page.getByTestId("speech-playback-control")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        375
      );
    }
  });
});
