import { Redirect } from "expo-router";
import { useMobileSession } from "@/session/use-mobile-session";

export default function AuthIndexRoute() {
  const { phase } = useMobileSession();
  return (
    <Redirect
      href={phase === "signed-in" ? "/(auth)/unlock" : "/(auth)/login"}
    />
  );
}
