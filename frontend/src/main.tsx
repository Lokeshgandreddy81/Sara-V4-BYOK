import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { initializeColorTheme } from "./app/theme/colorTheme";
import "./index.css";
import "@xyflow/react/dist/style.css";

initializeColorTheme();

createRoot(document.getElementById("root")!).render(<App />);
