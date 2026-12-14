import { useLayoutEffect, useRef, useState } from "react";
import { dragOrigin, listenForDrag, settleTiming, trackDrag } from "../lib/drag";
import type { MessageExcerpt } from "../lib/types";
import { IconBack, IconChevron } from "./Icons";

// The sheet's grabber handles dismissal. Only claim horizontal pulls on
// prose, leaving nested scrollers, links and long-press selection alone.
export function ReaderSwipe({ previous, next, select }: {
  previous?: MessageExcerpt; next?: MessageExcerpt; select: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [peek, setPeek] = useState<MessageExcerpt>();
  useLayoutEffect(() => {
    const under = ref.current!;
    const panel = under.parentElement!;
    let cancel: (() => void) | undefined;
    const start = (down: PointerEvent) => {
      if (cancel || down.pointerType !== "touch" || !down.isPrimary ||
          down.clientX < 24 || down.clientX > innerWidth - 24 ||
          (visualViewport?.scale ?? 1) > 1 || window.getSelection()?.toString()) return;
      const origin = dragOrigin(down);
      const page = origin?.closest<HTMLElement>(".original-content");
      if (!page || !panel.contains(page) ||
          origin?.closest("button, a, img, input, pre, table, .code-block, .table-block, [data-peek]")) return;

      const drag = trackDrag(0, down.timeStamp);
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const width = page.offsetWidth;
      const threshold = Math.min(130, width * .29);
      let sign = 0;
      let destination: MessageExcerpt | undefined;
      let slide: Animation | undefined;
      let offset = 0;
      const reset = () => {
        stop();
        if (slide) {
          slide.onfinish = null;
          slide.cancel();
        }
        page.style.removeProperty("translate");
        page.classList.remove("turning");
        if (destination) setPeek(undefined);
        cancel = undefined;
      };
      cancel = reset;
      const move = (e: PointerEvent) => {
        const dx = e.clientX - down.clientX;
        const dy = Math.abs(e.clientY - down.clientY);
        if (!sign) {
          if (Math.max(Math.abs(dx), dy) < 10) return;
          if (Math.abs(dx) < dy * 1.6 || e.timeStamp - down.timeStamp > 400 || window.getSelection()?.toString()) return reset();
          sign = Math.sign(dx);
          destination = sign > 0 ? previous : next;
          if (!destination) return reset();
          setPeek(destination);
          under.style.top = page.offsetTop + "px";
          under.style.height = page.offsetHeight + "px";
          under.style.setProperty("--finger", down.clientY - page.getBoundingClientRect().top + "px");
          page.classList.add("turning");
        }
        const distance = Math.max(0, sign * dx);
        drag.move(distance, e.timeStamp);
        // Follow the finger up to the threshold, then offer resistance.
        offset = Math.min(distance, threshold) + Math.max(0, distance - threshold) * .54;
        page.style.translate = sign * Math.min(offset, width) + "px";
        under.style.setProperty("--room", offset + 12 + "px");
        under.classList.toggle("ready", distance >= threshold);
      };
      const end = (e: PointerEvent) => {
        if (!destination) return reset();
        const id = destination.id;
        const distance = sign * (e.clientX - down.clientX);
        const { commit, speed } = drag.release(distance, e.timeStamp, threshold);
        const advance = commit && distance > Math.abs(e.clientY - down.clientY) && !window.getSelection()?.toString();
        const finish = () => {
          reset();
          if (advance) select(id);
        };
        if (reduced) return finish();
        const target = advance ? width : 0;
        const timing = settleTiming(target - offset, speed);
        slide = page.animate([{ translate: page.style.translate }, { translate: sign * target + "px" }],
          { ...timing, duration: Math.min(timing.duration, 195) });
        slide.onfinish = finish;
      };
      const stop = listenForDrag(down, move, end, reset);
    };
    panel.addEventListener("pointerdown", start, { passive: true });
    return () => {
      cancel?.();
      panel.removeEventListener("pointerdown", start);
    };
  }, [previous, next, select]);

  return (
    <div className="reader-neighbor" ref={ref} inert aria-hidden hidden={!peek}>
      {peek && <Preview message={peek} previous={peek === previous} />}
    </div>
  );
}

function Preview({ message, previous }: { message: MessageExcerpt; previous?: boolean }) {
  return (
    <div className={previous ? "previous" : "next"}>
      <span>{previous ? <><IconBack /> Previous</> : <>Next <IconChevron /></>}</span>
      <strong dir="auto">{message.title || message.agent || "Untitled thread"}</strong>
      <p dir="auto">{message.preview || message.filenames[0]}</p>
    </div>
  );
}
