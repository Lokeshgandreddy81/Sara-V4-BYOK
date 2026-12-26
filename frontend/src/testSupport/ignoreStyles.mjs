import { registerHooks } from "node:module";

// Components import stylesheets (KaTeX, for example), which only a bundler can load.
registerHooks({
  load: (url, context, nextLoad) =>
    url.endsWith(".css")
      ? { format: "module", source: "", shortCircuit: true }
      : nextLoad(url, context),
});
