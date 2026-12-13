// On touch devices the keyboard can resize only the visual viewport.
// Leave browser pinch zoom alone.
export function fitToKeyboard(backdrop: HTMLElement | null) {
  const viewport = window.visualViewport;
  if (!backdrop || !viewport) return;
  const fit = () => {
    if (viewport.scale !== 1) return;
    backdrop.style.height = viewport.height + "px";
    backdrop.style.top = viewport.offsetTop + "px";
  };
  fit();
  viewport.addEventListener("resize", fit);
  viewport.addEventListener("scroll", fit);
  return () => {
    viewport.removeEventListener("resize", fit);
    viewport.removeEventListener("scroll", fit);
    backdrop.style.removeProperty("height");
    backdrop.style.removeProperty("top");
  };
}
