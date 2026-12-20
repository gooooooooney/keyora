import { Redirect } from "expo-router";
import { useMobileSession } from "@/session/use-mobile-session";

export default function AuthIndexRoute() {
  const { phase } = useMobileSession();
  return (
    <Redirect
      href={
        phase === "signed-in" || phase === "offline"
          ? "/(auth)/unlock"
          : "/(auth)/login"
      }
    />
  );
}
