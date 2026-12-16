# Chat UI refinement

Strict UI/UX audit of the chat feature (desktop 1440, phone 390, dark + light), fixed one atomic item at a time.

Write scope: `frontend/src/features/chat/**`, `frontend/src/index.css`.

| Task | Item                                                                                                                             | Status |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- | ------ |
| T1   | Phone code blocks: line numbers offset one row (44px touch-target rule inflates line-number buttons)                             | done   |
| T2   | Stray "—" conversation scrubber shown for 1–2 turn chats                                                                         | done   |
| T3   | Scroll-to-bottom button covers the last lines of answer text on phone                                                            | done   |
| T4   | Tables break out to full width at 4+ columns even when content is short; misaligned left edge                                    | done   |
| T5   | Phone table cards stack label over value; very tall                                                                              | done   |
| T6   | Composite cards: hardcoded "Learning presentation" eyebrow, ragged left edges, large gaps, deep phone indents, untinted callouts | done   |
| T7   | `##` headings same size as bold body text                                                                                        | done   |
| T8   | Blockquotes have no visible rule                                                                                                 | done   |
| T9   | Inline code inflates line height and splits short tokens                                                                         | done   |
| T10  | Three stacked action rows under each answer                                                                                      | done   |
| T11  | Phone header crushes chat title                                                                                                  | done   |
| T12  | Composer duplicate model name / Refine state                                                                                     | done   |

Definition of Done per task: change verified by screenshot at 1440 and 390 in dark and light; `npm run typecheck`, `npm test`, `npm run build` clean.

## Known Issues

- T10: Read aloud is an icon in the response action row; the outputs count sits at the row's right end (Review pill desktop-only; the header review button covers phones).
- T11: on phones Share and Export moved from the header into the session title menu, giving the title the space.
- T12: the telemetry line repeats the model name only below `lg`, where the composer abbreviates it to "Model".
- `multi-chat-concurrency.spec.ts` now asserts the scrubber rail is hidden on phones (T2 decision).
- Global phone rule `:is(button,[role=button]) { min-width/height: 46px }` in `index.css` inflates every compact control below 1024px; T1/T3 add local exemptions, but the rule itself should become opt-in.
- Roadmaps (outside this spec): fixed `nodeGuides/index.ts` loader guard (`typeof import.meta.glob` is always false at runtime, so no guide ever loaded). Content issue remains: 4,202 / 13,881 nodes share an identical description with a sibling in the same roadmap.

## Theme consistency pass (2026-12-16)

Scanned 12 themes × 7 screens with Playwright (mocked API). Fixed:

- `colorTheme.ts`: `--text-muted` / `--text-weak` lifted to WCAG 4.5:1 in 8 themes, hierarchy kept; pinned by a contrast test in `colorTheme.test.ts`.
- `ChatSidebar.tsx`: "Recents" label and heading used hardcoded greys; now `--text-muted`.
- `ProjectsPage.tsx`: standalone `/projects` route was unthemed (white in dark themes); now wrapped in the themed surface.
- `RoadmapPage.tsx`: `/roadmap?roadmap=…&topic=…` redirect dropped its query params.
- `roadmapNodePresentation.tsx`: node progress markers used fixed white/black borders and vanished on themed nodes; now `currentColor`.
- `index.css`: roadmap Free Resources badges and heading re-tinted for dark themes (scoped CSS; the inspector file belongs to the in-flight roadmap work).

Not issues: roadmap stage nodes render in the theme's `--text-strong` (intentional inverted style); inverted primary buttons and chart colours.

## Roadmap node guides (2026-12-16)

Finding: of 13,881 node guides only 821 were written for their topic; 8,860 were fill-in templates and 4,200 shared one paragraph with siblings, with generic links (one SQL tutorial on 850 nodes).

Decision (user): hide filler now, then write real guides for the most-used roadmaps first.

- Step 1 (done): filler descriptions removed; generic links (reused on >4 nodes of a roadmap) removed; guides left with nothing were dropped, so the topic panel shows only real content plus Ask Sara. `nodeGuides.test.ts` now enforces quality instead of coverage: no template phrases, no description shared inside a roadmap, no link on more than 6 nodes of a roadmap, keys must be real nodes.
- Step 2 (done): real descriptions and live-checked topic links for Frontend, Backend, Full Stack, DevOps, Python, React, SQL and AI Engineer (1,378 nodes written; every node in these 8 roadmaps now has a guide), one writer per roadmap; every link fetched live (HTTP 200) before merge.
- Remaining roadmaps: links-only or empty until written.
