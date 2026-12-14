import { useEffect, useState } from "react";

const layouts = {
  inbox: "(min-width: 760px)",
  thread: "(min-width: 960px)",
  smallPhone: "(width < 375px)",
  short: "(max-height: 600px)",
  reader: "(min-width: 960px) and (min-height: 520px)",
  beside: "(min-width: 1280px) and (min-height: 520px)",
  tablet: "(min-width: 760px) and (width < 960px) and (min-height: 500px)",
  // A 1160px conversation leaves a margin on either side.
  margin: "(min-width: 1280px) and (min-height: 520px) and (hover: hover) and (pointer: fine)",
};
export function useWideLayout(layout: keyof typeof layouts = "thread") {
  const [screen] = useState(() => window.matchMedia(layouts[layout]));
  const [wide, setWide] = useState(screen.matches);
  useEffect(() => {
    const resize = () => setWide(screen.matches);
    screen.addEventListener("change", resize);
    return () => screen.removeEventListener("change", resize);
  }, [screen]);
  return wide;
}
