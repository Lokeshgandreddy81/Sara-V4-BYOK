import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("katex/dist/katex.min.css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { AssistantResponse } = await import("./AssistantResponse.js");

const RICH = `## A *closer* look

Use **HNSW indexes** with \`ef_search\`, see [the docs](https://example.com/a/long/path).

1. **First step** is *here*
2. Then \`run it\`
   - nested **bold** item
   1. nested number

* starred
- dashed

| Index | Build |
| :--- | ---: |
| **HNSW** | \`Slow\` |

> A quote with **bold** text

$$E = mc^2$$

Inline $a^2 + b^2$ maths, ~~struck~~ and ***both*** styles.

- [x] Done task
- [ ] Open task

---

\`\`\`ts
const a = 1;
\`\`\`

Last line.`;

const PROSE = `Seats cost $5 and $10, so 2 * 3 of them in snake_case_name is **bold *and italic* text** here.

Read [the **full** docs](https://example.com/a_b_c) or run \`npm test\` and \`\`a \` b\`\` first. This is _quietly_ ***very*** ~~old~~ new [1].

* **First:** do *this*
* Second [link](https://example.com/(x)) done

1. One
   continues
2. Two **strong**

> Quoted *words* end.

## The **last** part

Done.`;

const render = (content: string, isStreaming: boolean) =>
  renderToStaticMarkup(
    createElement(AssistantResponse, { content, isStreaming, showSpeechPlayback: false })
  );
const withoutTags = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
const cutOffs = (text: string) => Array.from({ length: text.length }, (_, end) => end + 1);

// A line such as "1. " once sent the renderer into an endless loop, which froze the whole page.
test("an answer can be cut off anywhere, during streaming or for good", () => {
  for (const text of [RICH, PROSE, RICH.replaceAll("\n", "\r\n")]) {
    for (const end of cutOffs(text)) {
      assert.ok(render(text.slice(0, end), true));
      assert.ok(render(text.slice(0, end), false));
    }
  }
  for (const marker of ["1. ", "2) ", "- ", "* ", "+ ", "> ", "# ", "| ", "   1. ", "- [ ] "]) {
    assert.ok(render(`Steps:\n\n${marker}`, false), marker);
    assert.ok(render(`1. One\n${marker}\n${marker}\n\nEnd`, false), marker);
  }
});

test("markup that is still being written is never shown", () => {
  for (const end of cutOffs(RICH)) {
    const markup = render(RICH.slice(0, end), true);
    const shown = markup.replace(/<(annotation|pre|code)\b[\s\S]*?<\/\1>/g, "").split(/<[^>]*>/);
    const raw = shown.filter((text) => /[*|`#~$[]|\]\(|&gt;|^\s*-+\s*$/.test(text));
    assert.deepEqual(raw, [], `after ${JSON.stringify(RICH.slice(Math.max(0, end - 30), end))}`);
  }
});

test("text on screen only grows while an answer arrives", () => {
  const final = withoutTags(render(PROSE, false));
  for (const end of cutOffs(PROSE)) {
    const shown = withoutTags(render(PROSE.slice(0, end), true));
    assert.ok(
      final.startsWith(shown),
      `${JSON.stringify(shown.slice(-40))} after ${JSON.stringify(PROSE.slice(Math.max(0, end - 25), end))}`
    );
  }
});
