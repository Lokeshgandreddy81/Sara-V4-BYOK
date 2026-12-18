import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CONNECTOR_CATALOG } from "@charan-interiors/contracts";
import { CatalogLogo } from "./CatalogLogo";
import { CATALOG_BRAND_ICONS, CATALOG_IMAGE_LOGOS } from "./catalogLogoMarks";

/** Vendors with no mark we can ship yet; they keep the category icon. */
const NO_MARK_YET = new Set(["deepwiki"]);

const publicDir = fileURLToPath(new URL("../../../../public", import.meta.url));

function render(id: string, name = id) {
  return renderToStaticMarkup(React.createElement(CatalogLogo, { id, name, size: 28 }));
}

test("every catalog connector shows its own brand mark", () => {
  for (const { id } of CONNECTOR_CATALOG) {
    if (NO_MARK_YET.has(id)) continue;
    assert.ok(CATALOG_BRAND_ICONS[id] || CATALOG_IMAGE_LOGOS[id], `no logo for ${id}`);
  }
});

test("every mark points at a real catalog connector and a shipped file", () => {
  const ids = new Set(CONNECTOR_CATALOG.map((connector) => connector.id));
  for (const id of [...Object.keys(CATALOG_BRAND_ICONS), ...Object.keys(CATALOG_IMAGE_LOGOS)]) {
    assert.ok(ids.has(id), `logo for unknown connector ${id}`);
  }
  for (const src of Object.values(CATALOG_IMAGE_LOGOS)) {
    assert.ok(existsSync(`${publicDir}${src}`), `missing file ${src}`);
  }
});

test("a plugin shows the mark of its main connector", () => {
  assert.match(render("product-planner", "Product Planner"), /aria-label="Linear"/);
  assert.match(
    render("meeting-follow-up", "Meeting Follow-up"),
    /\/logos\/connectors\/granola\.svg/
  );
});

test("catalog connectors use their exact mark, not a name guess (Prisma Postgres is Prisma)", () => {
  assert.match(render("prisma", "Prisma Postgres"), /aria-label="Prisma"/);
});

test("plugins with no connector still get a fitting icon, not the generic chip", () => {
  const generic = render("unknown-thing-xyz");
  assert.notEqual(render("deep-researcher", "Deep Researcher"), generic);
  assert.notEqual(render("executive-brief", "Executive Brief"), generic);
});
