// Node callers resolve even saved models synchronously, before handling requests.
import snapshot from "./types/modelsDevCatalog.generated.json" with { type: "json" };
import { installModelCatalog } from "./types/models.js";

installModelCatalog(snapshot.models);
export * from "./browser.js";
