import { useSyncExternalStore } from "react";

const desktop = "(min-width: 768px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(desktop);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getDirection() {
  return window.matchMedia(desktop).matches ? "right" : "down";
}

export function useEditorDrawerDirection() {
  return useSyncExternalStore(subscribe, getDirection);
}
