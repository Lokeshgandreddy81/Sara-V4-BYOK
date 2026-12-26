import { expect, test, type Locator, type Page } from "@playwright/test";

interface LabelAuditResult {
  svgWidth: number;
  svgHeight: number;
  visibleTexts: string[];
  minContrast: number;
  failingLabels: Array<{ text: string; fg: string; bg: string; ratio: number }>;
}

/**
 * Evaluates rendered SVG geometry, visible labels, and WCAG 2.1 text/background contrast
 * directly inside Chromium/WebKit using computed styles and SVG geometry.
 */
async function auditRenderedSvg(container: Locator): Promise<LabelAuditResult> {
  const candidates = await container.locator("svg").all();
  let svg = candidates[0];
  let largestArea = 0;
  for (const candidate of candidates) {
    const area = await candidate.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width * rect.height;
    });
    if (area > largestArea) {
      largestArea = area;
      svg = candidate;
    }
  }
  if (!svg) throw new Error("No SVG found in visual container.");
  await expect(svg).toBeVisible();

  return svg.evaluate((svgEl) => {
    const parseRgb = (raw: string | null | undefined): [number, number, number, number] | null => {
      if (!raw || raw === "none" || raw === "transparent") return null;
      const rgbaMatch =
        /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(raw);
      if (rgbaMatch) {
        return [
          Number(rgbaMatch[1]),
          Number(rgbaMatch[2]),
          Number(rgbaMatch[3]),
          rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1,
        ];
      }
      const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw.trim());
      if (hexMatch) {
        const hex = hexMatch[1]!;
        if (hex.length === 3) {
          return [
            parseInt(hex[0]! + hex[0]!, 16),
            parseInt(hex[1]! + hex[1]!, 16),
            parseInt(hex[2]! + hex[2]!, 16),
            1,
          ];
        }
        return [
          parseInt(hex.slice(0, 2), 16),
          parseInt(hex.slice(2, 4), 16),
          parseInt(hex.slice(4, 6), 16),
          1,
        ];
      }
      return null;
    };

    const relativeLuminance = ([r, g, b]: [number, number, number]): number => {
      const toLinear = (channel: number) => {
        const s = channel / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    };

    const contrastRatio = (fg: [number, number, number], bg: [number, number, number]): number => {
      const l1 = relativeLuminance(fg);
      const l2 = relativeLuminance(bg);
      const lighter = Math.max(l1, l2);
      const darker = Math.min(l1, l2);
      return (lighter + 0.05) / (darker + 0.05);
    };

    const resolveBackgroundForText = (textEl: Element): [number, number, number] => {
      // The group's shape in the SVG (node rect/polygon/path/circle or edgeLabel rect), otherwise
      // the nearest background behind the diagram.
      let cursor: Element | null = textEl.parentElement;
      while (cursor) {
        const textRect = textEl.getBoundingClientRect();
        const centerX = textRect.left + textRect.width / 2;
        const centerY = textRect.top + textRect.height / 2;
        const shapes = Array.from(
          cursor.querySelectorAll(
            ":scope > rect, :scope > polygon, :scope > circle, :scope > ellipse, :scope > path.basic, :scope > .label-container > path"
          )
        );
        const shape = shapes.find((candidate) => {
          const rect = candidate.getBoundingClientRect();
          return (
            centerX >= rect.left &&
            centerX <= rect.right &&
            centerY >= rect.top &&
            centerY <= rect.bottom
          );
        });
        if (shape) {
          const shapeStyle = window.getComputedStyle(shape);
          const fill = parseRgb(shapeStyle.fill);
          if (fill && fill[3] > 0.1) {
            return [fill[0], fill[1], fill[2]];
          }
        }
        const htmlBg = parseRgb(window.getComputedStyle(cursor).backgroundColor);
        if (htmlBg && htmlBg[3] > 0.1) {
          return [htmlBg[0], htmlBg[1], htmlBg[2]];
        }
        cursor = cursor.parentElement;
      }
      return [255, 255, 255];
    };

    const svgRect = svgEl.getBoundingClientRect();
    const textElements = Array.from(svgEl.querySelectorAll("text"));
    const visibleTexts: string[] = [];
    let minContrast = Number.POSITIVE_INFINITY;
    const failingLabels: Array<{ text: string; fg: string; bg: string; ratio: number }> = [];

    for (const textEl of textElements) {
      const content = (textEl.textContent || "").replace(/\s+/g, " ").trim();
      if (!content) continue;
      const rect = textEl.getBoundingClientRect();
      const style = window.getComputedStyle(textEl);
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        style.visibility === "hidden" ||
        Number(style.opacity) === 0
      ) {
        continue;
      }
      visibleTexts.push(content);

      // The line inside a label can have a colour of its own.
      const ink = window.getComputedStyle(textEl.querySelector("tspan:not(:has(*))") ?? textEl);
      const fgRaw = parseRgb(ink.fill) ?? parseRgb(ink.color) ?? [15, 23, 42, 1];
      const bgRgb = resolveBackgroundForText(textEl);
      const ratio = contrastRatio([fgRaw[0], fgRaw[1], fgRaw[2]], bgRgb);
      if (ratio < minContrast) minContrast = ratio;
      if (ratio < 4.5) {
        failingLabels.push({
          text: content,
          fg: `rgb(${fgRaw[0]}, ${fgRaw[1]}, ${fgRaw[2]})`,
          bg: `rgb(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]})`,
          ratio: Number(ratio.toFixed(2)),
        });
      }
    }

    return {
      svgWidth: svgRect.width,
      svgHeight: svgRect.height,
      visibleTexts,
      minContrast: Number.isFinite(minContrast) ? Number(minContrast.toFixed(2)) : 0,
      failingLabels,
    };
  });
}

async function openPreview(page: Page, themeId: string) {
  await page.addInitScript((id) => localStorage.setItem("sara_color_theme_v1", id), themeId);
  await page.goto("/visual-pipeline-preview.html");
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", themeId);
  const renderedDiagrams = page.locator(".diagram-render-reveal svg");
  await expect(renderedDiagrams).toHaveCount(7);
  await expect(renderedDiagrams.first()).toBeVisible();
}

test("every diagram label stays readable in a dark theme", async ({ page }) => {
  await openPreview(page, "dark-modern");
  for (const testId of [
    "case-compact-flowchart",
    "case-sequence-diagram",
    "case-state-diagram",
    "case-class-diagram",
    "case-composite-chart",
    "case-persisted-artifact",
  ]) {
    const audit = await auditRenderedSvg(page.getByTestId(testId));
    expect(audit.visibleTexts.length, testId).toBeGreaterThan(1);
    expect(audit.failingLabels, testId).toEqual([]);
  }
});

test.describe("Sara Visual Pipeline E2E (Chromium + WebKit)", () => {
  test.beforeEach(({ page }) => openPreview(page, "total-default"));

  test("renders flowchart with visible labels, non-zero bounding box, and >= 4.5:1 contrast", async ({
    page,
  }) => {
    const section = page.getByTestId("case-compact-flowchart");
    const audit = await auditRenderedSvg(section);

    expect(audit.svgWidth).toBeGreaterThan(100);
    expect(audit.svgHeight).toBeGreaterThan(60);
    const corpus = audit.visibleTexts.join(" ").replace(/\s+/g, "").toLowerCase();
    expect(corpus).toContain("usersubmitsdiagram");
    expect(corpus).toContain("renderverifiedvisual");
    expect(corpus).toContain("runboundedrepair");
    expect(
      audit.failingLabels,
      `Contrast failures: ${JSON.stringify(audit.failingLabels)}`
    ).toEqual([]);
    expect(audit.minContrast).toBeGreaterThanOrEqual(4.5);
  });

  test("renders classDiagram with readable dark-on-light contrast >= 4.5:1", async ({ page }) => {
    const section = page.getByTestId("case-class-diagram");
    const audit = await auditRenderedSvg(section);

    expect(audit.svgWidth).toBeGreaterThan(100);
    expect(audit.svgHeight).toBeGreaterThan(60);
    const corpus = audit.visibleTexts.join(" ").replace(/\s+/g, "").toLowerCase();
    expect(corpus).toContain("visualvalidator");
    expect(corpus).toContain("diagramrenderer");
    expect(
      audit.failingLabels,
      `Contrast failures: ${JSON.stringify(audit.failingLabels)}`
    ).toEqual([]);
    expect(audit.minContrast).toBeGreaterThanOrEqual(4.5);
  });

  test("renders stateDiagram-v2 with visible state labels and >= 4.5:1 contrast", async ({
    page,
  }) => {
    const section = page.getByTestId("case-state-diagram");
    const audit = await auditRenderedSvg(section);

    expect(audit.svgWidth).toBeGreaterThan(100);
    expect(audit.svgHeight).toBeGreaterThan(60);
    const corpus = audit.visibleTexts.join(" ").replace(/\s+/g, "").toLowerCase();
    expect(corpus).toContain("streaming");
    expect(corpus).toContain("validating");
    expect(corpus).toContain("rendered");
    expect(
      audit.failingLabels,
      `Contrast failures: ${JSON.stringify(audit.failingLabels)}`
    ).toEqual([]);
    expect(audit.minContrast).toBeGreaterThanOrEqual(4.5);
  });

  test("renders quantitative bar chart with visible axis/bar labels and >= 4.5:1 contrast", async ({
    page,
  }) => {
    const section = page.getByTestId("case-composite-chart");
    const chartFigure = section.locator("figure").last();
    const audit = await auditRenderedSvg(chartFigure);

    expect(audit.svgWidth).toBeGreaterThan(150);
    expect(audit.svgHeight).toBeGreaterThan(80);
    const corpus = audit.visibleTexts.join(" ").replace(/\s+/g, "").toLowerCase();
    expect(corpus).toContain("redishitredishit");
    expect(corpus).toContain("postgresmisspostgresmiss");
    expect(
      audit.failingLabels,
      `Contrast failures: ${JSON.stringify(audit.failingLabels)}`
    ).toEqual([]);
    expect(audit.minContrast).toBeGreaterThanOrEqual(4.5);
  });

  test("renders reopened Mermaid artifact with >= 4.5:1 contrast and interactive DiagramPreviewTools", async ({
    page,
  }) => {
    const section = page.getByTestId("case-persisted-artifact");
    const audit = await auditRenderedSvg(section);

    expect(audit.svgWidth).toBeGreaterThan(100);
    expect(audit.svgHeight).toBeGreaterThan(50);
    const corpus = audit.visibleTexts.join(" ").replace(/\s+/g, "").toLowerCase();
    expect(corpus).toContain("studentbrowser");
    expect(corpus).toContain("apigateway");
    expect(corpus).toContain("coursedatabase");
    expect(
      audit.failingLabels,
      `Contrast failures: ${JSON.stringify(audit.failingLabels)}`
    ).toEqual([]);
    expect(audit.minContrast).toBeGreaterThanOrEqual(4.5);

    // Open interactive preview modal and verify DiagramPreviewTools mounts with parsed components
    await section.getByRole("button", { name: /Open diagram preview/i }).click();
    const tools = page
      .getByRole("region", { name: /Diagram learning tools/i })
      .or(page.locator('[aria-label="Diagram learning tools"]'));
    await expect(tools).toBeVisible();
    await expect(tools).toContainText("3 components");
  });

  test("renders flowchart fence alias with htmlLabels init, apostrophes, and nested parens", async ({
    page,
  }) => {
    const section = page.getByTestId("case-flowchart-alias");
    const audit = await auditRenderedSvg(section);

    expect(audit.svgWidth).toBeGreaterThan(100);
    expect(audit.svgHeight).toBeGreaterThan(60);
    const corpus = audit.visibleTexts.join(" ").replace(/\s+/g, "").toLowerCase();
    expect(corpus).toContain("user'srequest");
    expect(corpus).toContain("parse(json)");
    expect(corpus).toContain("saverecord");
    await expect(section.getByText("This diagram could not be displayed.")).toHaveCount(0);
  });

  test("renders tilde-fenced Mermaid diagram and JSON node-edge alias diagram", async ({
    page,
  }) => {
    const tildeSection = page.getByTestId("case-tilde-mermaid");
    const tildeAudit = await auditRenderedSvg(tildeSection);
    expect(tildeAudit.svgWidth).toBeGreaterThan(100);
    expect(tildeAudit.visibleTexts.join(" ").toLowerCase()).toContain("client app");

    const jsonDiagramSection = page.getByTestId("case-json-diagram-alias");
    await expect(jsonDiagramSection.getByText("Alias JSON Flowchart")).toBeVisible();
    await expect(jsonDiagramSection.getByText("User Input")).toBeVisible();
    await expect(jsonDiagramSection.getByText("Saved State")).toBeVisible();
    await expect(
      jsonDiagramSection.getByText("This visual needs a data correction before it can be shown.")
    ).toHaveCount(0);
  });
});
