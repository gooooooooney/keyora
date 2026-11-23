import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "#app-entry";
import { Notifications } from "./ui/sonner";
import "./app/styles.css";
import "./app/tailwind.css";
import "./app/vault-layout.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root.");
createRoot(root).render(
  <StrictMode>
    <App />
    <Notifications />
  </StrictMode>,
);
