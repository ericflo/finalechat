import { useEffect, useState } from "react";

// The inbox can fit two columns sooner than the conversation sidebar.
export function useWideLayout(layout: "inbox" | "thread" = "thread") {
  const [screen] = useState(() => window.matchMedia(layout === "inbox" ? "(min-width: 760px)" : "(min-width: 960px)"));
  const [wide, setWide] = useState(screen.matches);
  useEffect(() => {
    const resize = () => setWide(screen.matches);
    screen.addEventListener("change", resize);
    return () => screen.removeEventListener("change", resize);
  }, [screen]);
  return wide;
}
