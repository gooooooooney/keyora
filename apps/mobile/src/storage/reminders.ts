import * as SecureStore from "expo-secure-store";

const REMINDER_PREFIX = "keyora.rotation_reminder.";

const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

function sanitizeKey(recordId: string): string {
  return `${REMINDER_PREFIX}${recordId.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
}

export async function loadRotationReminder(
  recordId: string,
): Promise<Date | null> {
  try {
    const raw = await SecureStore.getItemAsync(sanitizeKey(recordId));
    if (!raw) return null;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return null;
    return new Date(ts);
  } catch {
    return null;
  }
}

export async function saveRotationReminder(
  recordId: string,
  date: Date | null,
): Promise<void> {
  const key = sanitizeKey(recordId);
  if (!date) {
    await SecureStore.deleteItemAsync(key);
    return;
  }
  await SecureStore.setItemAsync(key, String(date.getTime()), STORE_OPTIONS);
}
