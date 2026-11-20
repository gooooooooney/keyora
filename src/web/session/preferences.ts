import { create } from "zustand";

export const idlePresets: readonly number[] = [1, 5, 15];
export const maxIdleMinutes = 1440;
export const defaultIdleMinutes = 5;

export function clampIdleMinutes(value: number): number {
  if (!Number.isFinite(value)) return defaultIdleMinutes;
  const whole = Math.trunc(value);
  if (whole < 0) return 0;
  if (whole > maxIdleMinutes) return maxIdleMinutes;
  return whole;
}

type Theme = "light" | "dark";

function initialIdleMinutes(): number {
  const raw = localStorage.getItem("keyora-idle-minutes");
  const idleMinutes =
    raw === null || raw === ""
      ? defaultIdleMinutes
      : clampIdleMinutes(Number(raw));
  localStorage.setItem("keyora-idle-minutes", String(idleMinutes));
  return idleMinutes;
}

export const useVaultPreferences = create<{
  theme: Theme;
  idleMinutes: number;
  setTheme: (theme: Theme) => void;
  setIdleMinutes: (idleMinutes: number) => void;
}>((set) => ({
  theme: localStorage.getItem("keyora-theme") === "dark" ? "dark" : "light",
  idleMinutes: initialIdleMinutes(),
  setTheme: (theme) => set({ theme }),
  setIdleMinutes: (idleMinutes) => {
    const next = clampIdleMinutes(idleMinutes);
    localStorage.setItem("keyora-idle-minutes", String(next));
    set({ idleMinutes: next });
  },
}));
