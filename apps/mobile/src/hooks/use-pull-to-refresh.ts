import { useIsFocused } from "expo-router";
import { useRef, useState } from "react";

export function usePullToRefresh(refresh: () => Promise<void>) {
  const isFocused = useIsFocused();
  const inFlight = useRef(false);
  const [refreshing, setRefreshing] = useState(false);

  async function onRefresh() {
    if (!isFocused || inFlight.current) return;

    inFlight.current = true;
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      inFlight.current = false;
      setRefreshing(false);
    }
  }

  return { refreshing: isFocused && refreshing, onRefresh };
}
