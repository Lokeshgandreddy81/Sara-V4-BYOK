import assert from "node:assert/strict";
import test from "node:test";
import {
  getLinkedDocument,
  linkDocumentToThread,
  listLinkedDocuments,
  unlinkDocumentFromThread,
  type StorageLike,
} from "./threadDocumentLinks";

function createMemoryStorage(): StorageLike & { dump(): Record<string, string> } {
  const data = new Map<string, string>();
  return {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
    dump() {
      return Object.fromEntries(data.entries());
    },
  };
}

test("linkDocumentToThread, getLinkedDocument, and unlinkDocumentFromThread round-trip cleanly", () => {
  const storage = createMemoryStorage();
  const linked = linkDocumentToThread(
    "user-1",
    "conv-a",
    {
      documentId: "Designing Data-Intensive Apps.pdf",
      documentTitle: "Designing Data-Intensive Apps",
      pageCount: 616,
      chapterCount: 12,
      hybridRagIndexed: true,
      updatedAt: 1_700_000_000_000,
    },
    storage
  );

  assert.ok(linked);
  assert.equal(linked.documentId, "Designing-Data-Intensive-Apps.pdf");
  assert.equal(linked.documentTitle, "Designing Data-Intensive Apps");
  assert.equal(linked.pageCount, 616);
  assert.equal(linked.chapterCount, 12);
  assert.equal(linked.hybridRagIndexed, true);

  const fetched = getLinkedDocument("user-1", "conv-a", storage);
  assert.deepEqual(fetched, linked);

  const removed = unlinkDocumentFromThread("user-1", "conv-a", storage);
  assert.equal(removed, true);
  assert.equal(getLinkedDocument("user-1", "conv-a", storage), null);
  assert.equal(unlinkDocumentFromThread("user-1", "conv-a", storage), false);
});

test("isolates linked documents across different users", () => {
  const storage = createMemoryStorage();
  linkDocumentToThread(
    "user-1",
    "conv-shared-id",
    { documentId: "book-alpha.pdf", documentTitle: "Book Alpha" },
    storage
  );
  linkDocumentToThread(
    "user-2",
    "conv-shared-id",
    { documentId: "book-beta.pdf", documentTitle: "Book Beta" },
    storage
  );

  assert.equal(
    getLinkedDocument("user-1", "conv-shared-id", storage)?.documentId,
    "book-alpha.pdf"
  );
  assert.equal(getLinkedDocument("user-2", "conv-shared-id", storage)?.documentId, "book-beta.pdf");
  assert.equal(getLinkedDocument("user-3", "conv-shared-id", storage), null);
});

test("isolates linked documents across threads so switching threads never leaks another PDF", () => {
  const storage = createMemoryStorage();
  linkDocumentToThread(
    "user-1",
    "conv-pdf-1",
    { documentId: "distributed-systems.pdf", documentTitle: "Distributed Systems", pageCount: 420 },
    storage
  );
  linkDocumentToThread(
    "user-1",
    "conv-pdf-2",
    { documentId: "operating-systems.pdf", documentTitle: "Operating Systems", pageCount: 310 },
    storage
  );

  assert.equal(
    getLinkedDocument("user-1", "conv-pdf-1", storage)?.documentTitle,
    "Distributed Systems"
  );
  assert.equal(
    getLinkedDocument("user-1", "conv-pdf-2", storage)?.documentTitle,
    "Operating Systems"
  );
  assert.equal(getLinkedDocument("user-1", "conv-plain-chat", storage), null);
  assert.deepEqual(Object.keys(listLinkedDocuments("user-1", storage)).sort(), [
    "conv-pdf-1",
    "conv-pdf-2",
  ]);
});

test("recovers gracefully from corrupted localStorage payloads", () => {
  const storage = createMemoryStorage();
  storage.setItem("sara:thread-doc-links:v1:user-corrupt", "{not-valid-json");

  assert.equal(getLinkedDocument("user-corrupt", "conv-1", storage), null);
  assert.equal(storage.getItem("sara:thread-doc-links:v1:user-corrupt"), null);

  storage.setItem("sara:thread-doc-links:v1:user-corrupt", JSON.stringify(["unexpected", "array"]));
  assert.deepEqual(listLinkedDocuments("user-corrupt", storage), {});
  assert.equal(storage.getItem("sara:thread-doc-links:v1:user-corrupt"), null);

  // Subsequent writes succeed after recovery
  const recovered = linkDocumentToThread(
    "user-corrupt",
    "conv-1",
    { documentId: "clean-doc.pdf", documentTitle: "Clean Doc" },
    storage
  );
  assert.equal(recovered?.documentId, "clean-doc.pdf");
});

test("rejects invalid document IDs and empty user/conversation IDs", () => {
  const storage = createMemoryStorage();
  assert.equal(
    linkDocumentToThread("", "conv-1", { documentId: "a.pdf", documentTitle: "A" }, storage),
    null
  );
  assert.equal(
    linkDocumentToThread("user-1", "  ", { documentId: "a.pdf", documentTitle: "A" }, storage),
    null
  );
  assert.equal(
    linkDocumentToThread("user-1", "conv-1", { documentId: "///", documentTitle: "Bad" }, storage),
    null
  );
});
