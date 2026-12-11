/**
 * Subtle CSS boxShadow elevation tokens (New Architecture).
 * Never use legacy shadowOffset / elevation props.
 */
export const shadows = {
  card: "0 1px 2px rgba(15, 23, 42, 0.05)",
  glass: "0 8px 28px rgba(15, 23, 42, 0.08)",
  raised: "0 4px 14px rgba(15, 23, 42, 0.10)",
  overlay: "0 10px 30px rgba(15, 23, 42, 0.20)",
} as const;

export type ShadowToken = keyof typeof shadows;
