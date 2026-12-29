import { registerHooks } from "node:module";

// Components import stylesheets (KaTeX, for example) and Vite `?url` assets, which only a bundler can load.
registerHooks({
  load: (url, context, nextLoad) => {
    if (url.endsWith(".css")) {
      return { format: "module", source: "", shortCircuit: true };
    }
    if (url.includes("?url")) {
      return { format: "module", source: 'export default "";', shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
