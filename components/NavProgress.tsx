"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

const START = "sp-nav-start";
/** Show the bar for a move made by code (router.push), which no link click announces. */
export const startNavProgress = () => window.dispatchEvent(new Event(START));

/** Thin bar at the top of the screen from the moment an in-app link is clicked until the new page is shown. */
export default function NavProgress() {
  const path = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const [active, setActive] = useState(false);

  useEffect(() => { setActive(false); }, [path, search]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setActive(true);
    };
    const onStart = () => setActive(true);
    document.addEventListener("click", onClick, true);
    window.addEventListener(START, onStart);
    return () => { document.removeEventListener("click", onClick, true); window.removeEventListener(START, onStart); };
  }, []);

  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setActive(false), 20000); // safety: never stay stuck
    return () => clearTimeout(t);
  }, [active]);

  return active ? <div className="nav-progress" role="progressbar" aria-label="화면 불러오는 중" /> : null;
}
