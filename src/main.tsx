import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/index.css";
import { installGlobalErrorHandlers } from "./lib/errors";
import { initMediaSrc } from "./lib/platform";

installGlobalErrorHandlers();

// one quick IPC on Linux (no-op elsewhere) so a restored audiobook gets a playable URL
initMediaSrc().finally(() => createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
));
