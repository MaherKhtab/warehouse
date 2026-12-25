// إطارات غرفة التحكم المشتركة: رأس الصفحة، هيئة التحميل (بقياس المحتوى نفسه)، ورسالة المنع.
import Link from "next/link";
import type { ReactNode } from "react";
import { KxIcon } from "./icons";

export function Denied({ reason }: { reason: string }) {
  return (
    <div className="kx-page">
      <div className="kx-wrap">
        <div className="kx-panel kx-empty">
          <b>لا يمكن فتح غرفة التحكم</b>
          <p>{reason}</p>
          <p><Link className="kx-link" href="/">ارجع إلى الموقع</Link></p>
        </div>
      </div>
    </div>
  );
}

/** صفحة عادية: عنوان وسطر يشرحها ثم محتواها. */
export function PageFrame({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <div className="kx-page">
      <div className="kx-wrap">
        <header>
          <h1>{title}</h1>
          <p>{about}</p>
        </header>
        {children}
      </div>
    </div>
  );
}

/** زر الرجوع في رأس المحادثة (يظهر على الهاتف حيث لا شريط). */
export function BackLink({ href, label, always = false }: { href: string; label: string; always?: boolean }) {
  return (
    <Link href={href} className={always ? "kx-back always" : "kx-back"} aria-label={label} title={label}>
      <KxIcon name="back" />
    </Link>
  );
}

const Bone = ({ w, h, round }: { w: string; h: string; round?: boolean }) => <span className="kx-skel" style={{ inlineSize: w, blockSize: h, display: "block", borderRadius: round ? "50%" : undefined }} />;

export function RailSkeleton() {
  return (
    <aside className="kx-rail" aria-hidden="true">
      <div className="kx-brand"><Bone w="9rem" h="2rem" /></div>
      <Bone w="100%" h="2.5rem" />
      <div className="kx-list">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="kx-cu"><Bone w="2.625rem" h="2.625rem" round /><Bone w="80%" h="2.2rem" /><span /></div>
        ))}
      </div>
    </aside>
  );
}

export function TalkSkeleton() {
  return (
    <div className="kx-talk" aria-busy="true" aria-label="يُفتح">
      <div className="kx-chat">
        <div className="kx-head"><Bone w="2.625rem" h="2.625rem" round /><Bone w="13rem" h="2.4rem" /></div>
        <div className="kx-thread" />
        <div className="kx-say"><Bone w="100%" h="4.1rem" /></div>
      </div>
      <aside className="kx-side"><div className="kx-dial"><div style={{ display: "grid", placeItems: "center" }}><Bone w="18rem" h="18rem" round /></div></div></aside>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="kx-page" aria-busy="true" aria-label="يُفتح">
      <div className="kx-wrap"><Bone w="14rem" h="2.2rem" /><Bone w="100%" h="4rem" /><Bone w="100%" h="18rem" /></div>
    </div>
  );
}
