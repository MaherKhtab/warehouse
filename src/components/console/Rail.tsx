"use client";
// شريط غرفة التحكم: الزبائن بأرقامهم كقائمة محادثات، والبحث، والمواقع حين تتعدد، وصفحات الغرفة في الأسفل.
import Link from "next/link";
import { ALHADI_NAME } from "@/core/alhadi";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { EditionId } from "@/core/editions";
import type { SiteState } from "@/core/services/console";
import { playCue, setMuted, useSoundMuted } from "@/lib/sound";
import { normalizeArabic } from "@/lib/voice/interpret";
import { signOutAction } from "@/server/actions/auth";
import { KairosMark, KxIcon, type KxIconName } from "./icons";

export interface RailCustomer {
  ref: string;
  /** app = زبون تطبيق على جهازه. */
  site: EditionId | "app";
  no: string;
  href: string;
  name: string;
  owner: string;
  /** آخر ما جرى عنده، أو حالته إن كانت تحتاج انتباهاً. */
  line: string;
  when: string;
  status: string;
  tone: "ok" | "warn" | "bad";
}

const NAV: readonly { href: string; label: string; icon: KxIconName }[] = [
  { href: "/admin", label: "الزبائن", icon: "chat" },
  { href: "/admin/apps", label: "التطبيقات", icon: "device" },
  { href: "/admin/billing", label: "الاشتراكات", icon: "card" },
  { href: "/admin/templates", label: "القوالب", icon: "grid" },
  { href: "/admin/requests", label: "الطلبات", icon: "wish" },
  { href: "/admin/customers", label: "الحسابات", icon: "users" },
];

/** اسم الموقع في التبويب: كلمة واحدة تكفي. */
const SHORT: Readonly<Record<EditionId, string>> = { warehouse: "المستودع", homeware: "منزلي", accounting: "المحاسبة", alhadi: ALHADI_NAME };

export function Rail({ customers, sites, store }: { customers: readonly RailCustomer[]; sites: readonly SiteState[]; store: string | null }) {
  const path = usePathname();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [site, setSite] = useState<EditionId | "app" | null>(null);
  const muted = useSoundMuted();
  const open = customers.find((c) => c.href === path || path.startsWith(`${c.href}/`)) ?? null;
  const apps = customers.some((c) => c.site === "app");

  const shown = useMemo(() => {
    const words = normalizeArabic(query).split(/\s+/).filter(Boolean);
    return customers.filter((c) => {
      if (site && c.site !== site) return false;
      const text = normalizeArabic(`${c.no} ${c.name} ${c.owner}`);
      return words.every((w) => (/^\d{1,6}$/.test(w) ? c.no.replace(/\D/g, "") === w : text.includes(w)));
    });
  }, [customers, query, site]);

  return (
    <aside className="kx-rail" data-home={path === "/admin" ? "" : undefined} aria-label="الزبائن">
      <div className="kx-brand">
        <KairosMark />
        <b>غرفة التحكم</b>
        <button type="button" className="kx-btn bare sm" popoverTarget="kx-menu" aria-label="المزيد">
          <KxIcon name="more" />
        </button>
        <div id="kx-menu" popover="auto" className="kx-menu">
          {store ? (
            <Link href="/" onClick={(e) => e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover()}>
              <KxIcon name="store" />
              متجري: {store}
            </Link>
          ) : null}
          <button
            type="button"
            aria-pressed={!muted}
            onClick={() => {
              setMuted(!muted);
              if (muted) playCue("success");
            }}
          >
            <KxIcon name={muted ? "mute" : "sound"} />
            {muted ? "الأصوات مكتومة" : "الأصوات مفعّلة"}
          </button>
          <form action={signOutAction}>
            <button>
              <KxIcon name="exit" />
              خروج
            </button>
          </form>
        </div>
      </div>

      <form
        role="search"
        className="kx-find"
        onSubmit={(e) => {
          e.preventDefault();
          const first = shown[0];
          if (first) router.push(first.href);
        }}
      >
        <KxIcon name="search" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث باسم أو رقم" aria-label="ابحث باسم الزبون أو رقمه" autoComplete="off" />
      </form>

      {sites.length > 1 || apps ? (
        <div className="kx-sites" role="group" aria-label="الموقع أو التطبيق">
          <button type="button" aria-pressed={site === null} onClick={() => setSite(null)}>الكل</button>
          {sites.map((s) => (
            <button key={s.id} type="button" aria-pressed={site === s.id} onClick={() => setSite(s.id)}>{SHORT[s.id]}</button>
          ))}
          {apps ? <button type="button" aria-pressed={site === "app"} onClick={() => setSite("app")}>التطبيقات</button> : null}
        </div>
      ) : null}
      {sites.filter((s) => s.error && (!site || s.id === site)).map((s) => (
        <p key={s.id} className="kx-off" role="status">{s.name}: {s.error}</p>
      ))}

      <nav className="kx-list" aria-label="محادثات الزبائن">
        {shown.map((c) => (
          <Link key={c.ref} href={c.href} className="kx-cu" aria-current={open === c ? "page" : undefined} title={c.status}>
            <span className="kx-no">
              {c.no}
              <i className={c.tone === "ok" ? undefined : c.tone} />
            </span>
            <div>
              <b>{c.name}</b>
              <p>{c.line}</p>
            </div>
            <time>{c.when}</time>
          </Link>
        ))}
        {shown.length === 0 ? (
          <p className="kx-none">{query ? `لا زبون يطابق «${query}»` : "لا زبائن بعد. أنشئ أول زبون من صفحة «التطبيقات»."}</p>
        ) : null}
      </nav>

      <nav className="kx-nav" aria-label="صفحات الغرفة">
        {NAV.map((n) => {
          const here = n.href === "/admin" ? path === "/admin" || path.startsWith("/admin/c/") : path.startsWith(n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={here ? "page" : undefined}>
              <KxIcon name={n.icon} />
              {n.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
