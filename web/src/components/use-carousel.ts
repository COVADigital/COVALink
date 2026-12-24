import { useEffect, useRef, useState, type ReactNode } from "react";

/** A list that scrolls sideways: whether it is at either end, and a press that moves it by `step` pixels. `content` is what it lists. */
export function useCarousel(content: ReactNode, step: (list: HTMLUListElement) => number) {
  const list = useRef<HTMLUListElement>(null);
  const [ends, setEnds] = useState({ start: true, end: true });

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const check = () => setEnds({ start: el.scrollLeft <= 1, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 });
    const sizes = new ResizeObserver(check);
    sizes.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => {
      sizes.disconnect();
      el.removeEventListener("scroll", check);
    };
  }, [content]);

  const move = (direction: 1 | -1) => {
    const el = list.current;
    if (!el) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: direction * step(el), behavior: calm ? "auto" : "smooth" });
  };
  return { list, ends, move };
}
