import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { IconTheme } from "./components/icons";
import "./styles.css";
import { injectPreconnect } from "./lib/fonts";
import { installStaleChunkReload } from "./lib/staleChunkReload";
import { initTheme } from "./store/useViewerStore";

installStaleChunkReload();
injectPreconnect();
initTheme();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element #root not found");

createRoot(rootElement).render(
  <StrictMode>
    <IconTheme>
      <App />
    </IconTheme>
  </StrictMode>,
);
