"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/", label: "오늘" },
  { href: "/members", label: "회원" },
  { href: "/group", label: "그룹수업" },
  { href: "/blocks", label: "동작 세트" },
  { href: "/library", label: "동작 라이브러리" },
  { href: "/stats", label: "통계" },
  { href: "/import", label: "엑셀 가져오기" },
];

export default function Nav() {
  const path = usePathname();
  return (
    <nav className="side" aria-label="주 메뉴">
      <div className="brand">Sun Pilates</div>
      {items.map((it) => {
        const on = it.href === "/" ? path === "/" : path.startsWith(it.href);
        return (
          <Link key={it.href} href={it.href} className={on ? "nav on" : "nav"}>
            {it.label}
            <Pending />
          </Link>
        );
      })}
      <div style={{ flex: 1 }} />
      <form action="/logout" method="post">
        <button className="nav" style={{ border: 0, background: "transparent", width: "100%", cursor: "pointer" }}>로그아웃</button>
      </form>
    </nav>
  );
}

/** Spinner next to the menu item that was just clicked, while its page loads. */
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="spinner small" aria-label="불러오는 중" style={{ marginLeft: "auto" }} /> : null;
}
