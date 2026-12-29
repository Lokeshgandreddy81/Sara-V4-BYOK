export { AppProvider } from "./state/AppContext";
export type { AppContextType, AppProviderProps } from "./state/AppContext";
export { useAppContext } from "./state/useAppContext";
export type { ChatChaptersScreenProps } from "./pages/ChatChaptersScreen";
export {
  embedStoredDocument,
  fetchChapterDocumentIndexStatus,
  normalizeChapterDocumentId,
} from "./services/chapterIndexClient";
export {
  THREAD_DOCUMENT_LINKS_EVENT,
  getLinkedDocument,
  linkDocumentToThread,
  unlinkDocumentFromThread,
  listLinkedDocuments,
} from "./services/threadDocumentLinks";
export type {
  LinkedThreadDocument,
  LinkThreadDocumentInput,
  StorageLike,
} from "./services/threadDocumentLinks";
export { PdfCanvasPages } from "./components/PdfCanvasPages";
