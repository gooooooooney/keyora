import { useEffect, useState } from "react";
import { Keyboard } from "react-native";

/**
 * Tracks whether the software keyboard is currently shown so a pinned bottom
 * action dock can drop the home-indicator safe-area padding while riding on
 * top of the keyboard (avoiding an extra 34pt gap above the keyboard).
 */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const showEvent =
      process.env.EXPO_OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      process.env.EXPO_OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, () => setOpen(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return open;
}
