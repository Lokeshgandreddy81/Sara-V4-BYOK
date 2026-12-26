# Choices: weak spots in Sara's core

Audit: [2026-12-26-core-weak-spots.md](../../docs/audits/2026-12-26-core-weak-spots.md)

## Triage

| Finding                      | Verdict                 | Reason                                                                                          |
| ---------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------- |
| W-01, W-11                   | **ACT NOW (P0)**        | Studying from a document is the core of the product, and it fails on the second question        |
| W-02                         | **ACT NOW (P0)**        | A student's textbook is the normal case, and half of it is lost without a word                  |
| W-03                         | **ACT NOW (P0)**        | Ordinary use is refused. Small change                                                           |
| W-04                         | **ACT NOW (P0)**        | Everybody without a key meets it with their first message                                       |
| W-05                         | **ACT NOW (P0)**        | The drawing pad can't be used on a desktop                                                      |
| W-06                         | **ACT NOW (P1)**        | Comes with W-01: the file has to move into the message anyway                                   |
| W-07 to W-10, W-15           | **ACT NOW (P1)**        | Bugs that everybody sees, and a browser gate that protects nothing while it is red              |
| W-12 to W-14                 | **ACT NOW (P2)**        | Bugs. Done where the same code is open anyway                                                   |
| W-16 to W-27                 | **ACT NOW**             | Bugs in the same code. W-07 became P0: models couldn't be picked with the mouse                 |
| W-28 to W-40, W-44 to W-57   | **ACT NOW**             | Bugs in the study commands, the second half of the core. W-29, W-30 and W-55 are security fixes |
| W-41                         | **ACT NOW (P0)**        | It stops paying users. No audit asked for it, and people have their own budget setting          |
| W-42, W-43                   | **ACT NOW (P0)**        | The app promises something that isn't true, and the law (DPDP Act) asks for both                |
| One chat for projects        | **OWNER DECIDES**       | See below                                                                                       |
| OCR for scanned PDFs in chat | **SCALE-GATED (DEFER)** | Chapters already does it. Revisit when more than 5% of attached PDFs have no text               |
| A separate vector database   | **REJECT**              | Postgres already holds the passages; the bottleneck was a cap, not the engine                   |
| Sara pays for a trial key    | **REJECT**              | Sara never pays for a user's work                                                               |

## Decisions

1. **Files of up to 120,000 bytes together are shown whole, with every question.** They stand before the first question, where a provider charges a fraction for text it has just seen. Of longer files the model gets the beginning, the passages that fit the question, and a tool that opens any page. This settles the open choice about indexed PDFs (finding F1 of the [December 21 audit](../../docs/audits/2026-12-21-main-chat-hybrid-rag-and-chapter-sync.md)).
2. **One store for document text.** The text of an attached file goes into the existing `document_chunks`, which already holds PDFs, is private to its owner and is covered by export and erasure. No new table and no migration.
3. **Files travel in the user's message.** The system prompt stays the same from turn to turn, so the discount for repeated text survives.
4. **The app names the files of a chat, the server loads them.** The list comes from the messages that are sent as history, so an edited or branched chat has exactly the files it shows. Temporary chats are never stored: the app sends their files again.
5. **Two limits.** Work that calls a model or runs code keeps 30 a minute. Loading and saving gets its own, higher one.
6. **The app stores the text itself.** It sends the text of a file once, under the hash of its content, and falls back to sending it with the question if that fails. The text is deleted with the last message or project that uses it. Embeddings follow in the background, and word search works without them.
7. **A question without an answer stays as it is.** Below it is one next step: connect a provider, answer with a model that has a key, or get the answer. Sara never writes a reply of its own in the model's place.
8. **The first model is the last choice, then a free one, then a balanced one that the user has a key for.** Sara never picks an expensive model by itself.
9. **Escape closes what is open and never leaves a chat.** On other pages it goes back only if nothing is open and nobody is typing.
10. **Positions on the screen go through `pageZoom.ts`.** Pointer positions and `getBoundingClientRect` count screen pixels, styles count pixels before the zoom.
11. **Sara's text search looks for any word of the question,** ranks by how rare the words are, and adds neighbours in meaning if the user's provider offers embeddings. Nothing ranks its results again: counting shared words made them worse.
12. **Only a budget that people set themselves can stop them.** It uses real prices and leaves free and local models alone. Teamwork keeps its own limit of $2 per run. The table and function of the old limit stay in the production database, unused, until the next migration.
13. **One list says which tables hold personal data** (`userData.ts`). The download and the erasure both use it, and a test compares it with the migrations. An erasure takes everything or nothing. Only the records of consents, requests and complaints stay, for the year that the law asks for.
14. **After an erasure you are signed out.** Whatever is still open in the browser can't be saved again. The account itself stays, so that you can start fresh.
15. **The database has the only copy of a study session.** Nothing is kept in memory between two requests, and each change is made on the version it was read from, so a restart, a second server or a stopped answer loses nothing.
16. **The server gives exercises their IDs,** and checks with each one whose it is. What Sara is told about an exercise is the one answered last, or the newest.
17. **A card that is still being learned comes back within the same sitting,** up to 20 minutes early, as in Anki. The number in the side bar counts only cards that are due.
18. **Cards outlive their chat; exercises and lessons are deleted with it.** People made the cards to keep.
19. **A linked PDF is read by the reader that Chapters already has on the server,** up to 20 MB and 100,000 characters. It runs in a process of its own with a time limit and without the server's settings and keys, because the file can come from anybody. No new dependency.
20. **Unsent text stays with its chat until the tab is closed,** in the browser only. Files are not kept, and nothing of a temporary chat is stored. Side questions, chapters and projects don't keep theirs.

## For the owner

**One chat for projects.** Projects have their own chat with its own code. It has no tools, web search or study modes, and every fix has to be made twice. The proposal is to open project chats in the normal chat, with the project's files and instructions attached. That changes how projects look and moves saved chats, so it is not part of this work.

**Deleting an account.** "Erase my data" now removes the data, but the login itself stays. Removing it can't be undone and needs the service key for sign-ins.

**Unused spending table.** Nothing reads the table `user_spend_limits` or calls the function `check_and_reserve_spend_paise` any more. The next migration can drop both.

**Adults only.** Onboarding asks people to confirm that they are at least 18. Many who learn from textbooks are younger. Whether Sara should be open to them is a question for the owner and for somebody who knows the law, as is the wording of the privacy notice.
