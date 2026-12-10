"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const icons: Record<string, React.ReactNode> = {
  "/": <><rect x="3.5" y="5" width="17" height="15" rx="2" {...P} /><path d="M3.5 10h17M8 3v4M16 3v4" {...P} /></>,
  "/members": <><circle cx="12" cy="8" r="3.5" {...P} /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" {...P} /></>,
  "/group": <><circle cx="8.5" cy="8.5" r="3" {...P} /><circle cx="16.5" cy="9.5" r="2.5" {...P} /><path d="M3 19c.6-3 2.8-4.6 5.5-4.6S13.4 16 14 19M14.5 14.6c2.6-.3 4.9 1.1 5.5 4.4" {...P} /></>,
  "/blocks": <><path d="M12 3.5 20 8l-8 4.5L4 8z" {...P} /><path d="m4 12 8 4.5 8-4.5M4 16l8 4.5 8-4.5" {...P} /></>,
  "/library": <><path d="M5 4.5h4v15H5zM10.5 4.5h4v15h-4z" {...P} /><path d="m16 5.4 3.6-.9 3 14.6-3.6.9" {...P} transform="translate(-2.5 0)" /></>,
  "/stats": <><path d="M4 20h16" {...P} /><path d="M7 16v-5M12 16V6M17 16v-8" {...P} /></>,
  "/import": <><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" {...P} /><path d="M4.5 14v4.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V14" {...P} /></>,
  "/settings": <><circle cx="12" cy="12" r="3" {...P} /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" {...P} /></>,
  "/export": <><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" {...P} /><path d="M4.5 14v4.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V14" {...P} /></>,
};

const items = [
  { href: "/", label: "스케줄" },
  { href: "/members", label: "회원" },
  { href: "/group", label: "그룹수업" },
  { href: "/blocks", label: "동작 세트" },
  { href: "/library", label: "동작 라이브러리" },
  { href: "/stats", label: "통계" },
  { href: "/import", label: "엑셀 가져오기" },
  { href: "/export", label: "엑셀 내보내기" },
  { href: "/settings", label: "설정" },
];

const KEY = "sp-nav-collapsed";

export default function Nav() {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try { setCollapsed(localStorage.getItem(KEY) === "1"); } catch { /* storage unavailable */ }
  }, []);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem(KEY, next ? "1" : "0"); } catch { /* ignore */ }
  };
  return (
    <nav className={collapsed ? "side collapsed" : "side"} aria-label="주 메뉴">
      <div className="side-head">
        <span className="brand">Sun Pilates</span>
        <button type="button" className="side-toggle" onClick={toggle} aria-expanded={!collapsed}
          aria-label={collapsed ? "메뉴 펼치기" : "메뉴 접기"} title={collapsed ? "메뉴 펼치기" : "메뉴 접기"}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
            {collapsed
              ? <path d="M4 7h16M4 12h16M4 17h16" {...P} />
              : <><rect x="3.5" y="4.5" width="17" height="15" rx="2" {...P} /><path d="M9.5 4.5v15M15.5 10l-2 2 2 2" {...P} /></>}
          </svg>
        </button>
      </div>
      <div className="side-items">
        {items.map((it) => {
          const on = it.href === "/" ? path === "/" : path.startsWith(it.href);
          return (
            <Link key={it.href} href={it.href} className={on ? "nav on" : "nav"} title={collapsed ? it.label : undefined} aria-label={collapsed ? it.label : undefined}>
              <svg className="nav-ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden>{icons[it.href]}</svg>
              <span className="nav-label">{it.label}</span>
              <Pending />
            </Link>
          );
        })}
        <div style={{ flex: 1 }} />
        <form action="/logout" method="post">
          <button className="nav" title={collapsed ? "로그아웃" : undefined} aria-label="로그아웃" style={{ border: 0, background: "transparent", width: "100%", cursor: "pointer" }}>
            <svg className="nav-ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden><path d="M14 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h8M10 12h10M16.5 8.5 20 12l-3.5 3.5" {...P} /></svg>
            <span className="nav-label">로그아웃</span>
          </button>
        </form>
      </div>
    </nav>
  );
}

/** Spinner next to the menu item that was just clicked, while its page loads. */
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="spinner small nav-pending" aria-label="불러오는 중" /> : null;
}
