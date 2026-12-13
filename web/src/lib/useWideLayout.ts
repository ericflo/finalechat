import { useEffect, useState } from "react";

// Shared by the two-column inbox and the conversation sidebar.
export function useWideLayout() {
  const [screen] = useState(() => window.matchMedia("(min-width: 960px)"));
  const [wide, setWide] = useState(screen.matches);
  useEffect(() => {
    const resize = () => setWide(screen.matches);
    screen.addEventListener("change", resize);
    return () => screen.removeEventListener("change", resize);
  }, [screen]);
  return wide;
}
