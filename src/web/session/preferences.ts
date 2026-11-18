import { create } from "zustand";

export const idleChoices = [1, 5, 15] as const;
type IdleMinutes = (typeof idleChoices)[number];
type Theme = "light" | "dark";

export const useVaultPreferences = create<{
  theme: Theme;
  idleMinutes: IdleMinutes;
  setTheme: (theme: Theme) => void;
  setIdleMinutes: (idleMinutes: IdleMinutes) => void;
}>((set) => ({
  theme: localStorage.getItem("keyora-theme") === "dark" ? "dark" : "light",
  idleMinutes:
    idleChoices.find(
      (choice) =>
        choice === Number(localStorage.getItem("keyora-idle-minutes")),
    ) ?? 5,
  setTheme: (theme) => set({ theme }),
  setIdleMinutes: (idleMinutes) => set({ idleMinutes }),
}));
