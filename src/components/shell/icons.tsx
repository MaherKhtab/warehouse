// أيقونات خطية موحّدة (24×24، سماكة 1.75) — مرسومة للمشروع بلا مكتبة خارجية.
import { EDITION } from "@/core/edition";
import type { SVGProps } from "react";

export type IconName =
  | "dashboard"
  | "stock"
  | "catalog"
  | "locations"
  | "labels"
  | "members"
  | "setup"
  | "stores"
  | "logout"
  | "menu"
  | "close"
  | "scan"
  | "kit"
  | "arrow"
  | "report"
  | "history"
  | "plus"
  | "download"
  | "shield"
  | "box"
  | "tag"
  | "tower"
  | "truck"
  | "pallet"
  | "waves"
  | "plug"
  | "receipt"
  | "tasks"
  | "package"
  // لوحة الأصناف في «منزلي»
  | "home"
  | "cart"
  | "folder"
  | "percent"
  | "printer"
  | "barcode"
  | "clipboard"
  | "search"
  | "chevron"
  | "check"
  | "x"
  | "pot"
  | "knife"
  | "spray"
  | "wrench"
  | "bulb"
  | "bath"
  | "gift"
  | "vase"
  | "jar"
  | "plate";

const PATHS: Record<IconName, React.ReactNode> = {
  home: <path d="M4 11.5 12 5l8 6.5M6.5 9.8V19h11V9.8M10 19v-5h4v5" />,
  cart: (
    <>
      <path d="M3.5 5h2l2.2 10h9.6l2-7H7" />
      <circle cx="9.5" cy="19" r="1.3" />
      <circle cx="16.5" cy="19" r="1.3" />
    </>
  ),
  folder: <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  percent: (
    <>
      <path d="M18 6 6 18" />
      <circle cx="7.5" cy="7.5" r="2" />
      <circle cx="16.5" cy="16.5" r="2" />
    </>
  ),
  printer: (
    <>
      <path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2" />
      <path d="M7 14h10v6H7z" />
    </>
  ),
  barcode: <path d="M4 6v12M7 6v12M10.5 6v12M13 6v12M16.5 6v12M20 6v12" />,
  clipboard: (
    <>
      <path d="M9 4.5h6v3H9zM8 6H6.5A1.5 1.5 0 0 0 5 7.5v11A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 17.5 6H16" />
      <path d="m9 13 2 2 4-4" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.5-4.5" />
    </>
  ),
  chevron: <path d="m6 9 6 6 6-6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  pot: (
    <>
      <path d="M5 10h14v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" />
      <path d="M3 11h2M19 11h2M8 10V8.5h8V10M12 8.5V7" />
    </>
  ),
  knife: <path d="M4 20 15.5 8.5a3.5 3.5 0 0 1 5 0l-9.8 9.8M8.5 15.5 6 18" />,
  spray: (
    <>
      <path d="M8 9h6v11H8zM9.5 9V6.5h3V9M12.5 7.5H15" />
      <path d="M17.5 5.5h.01M19.5 7.5h.01M17.5 9.5h.01" />
    </>
  ),
  wrench: <path d="M14.5 5.5a4 4 0 0 0-5 5L4.5 15.5a2 2 0 0 0 2.8 2.8l5-5a4 4 0 0 0 5-5l-2.5 2.5-2.3-.5-.5-2.3z" />,
  bulb: (
    <>
      <path d="M9 17h6M10 20h4" />
      <path d="M8.5 14.5A5.5 5.5 0 1 1 15.5 14.5c-.7.6-1 1.3-1 2.5h-5c0-1.2-.3-1.9-1-2.5z" />
    </>
  ),
  bath: (
    <>
      <path d="M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" />
      <path d="M6.5 12V6.5A2 2 0 0 1 10 5M7.5 19l-1 1.5M16.5 19l1 1.5" />
    </>
  ),
  gift: (
    <>
      <path d="M4.5 10h15v3h-15zM6 13h12v7H6zM12 10v10" />
      <path d="M12 10c-1.5-3-5-3.5-5-1.2C7 10 9 10 12 10c3 0 5 0 5-1.2 0-2.3-3.5-1.8-5 1.2z" />
    </>
  ),
  vase: <path d="M9.5 4h5M10 4v2.5c0 1.5-4 3-4 7.5 0 3.5 2.5 6 6 6s6-2.5 6-6c0-4.5-4-6-4-7.5V4" />,
  jar: (
    <>
      <path d="M7 5h10v3H7z" />
      <path d="M7.5 8h9a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 18.5v-9A1.5 1.5 0 0 1 7.5 8zM6 13h12" />
    </>
  ),
  plate: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4.5" />
    </>
  ),
  // حلقة المستودع: دائرة بمحطات
  tower: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="4.5" r="1.6" />
      <circle cx="18.5" cy="15.8" r="1.6" />
      <circle cx="5.5" cy="15.8" r="1.6" />
      <circle cx="12" cy="12" r="2.2" />
    </>
  ),
  truck: (
    <>
      <path d="M3 6h11v10H3z" />
      <path d="M14 10h4l3 3v3h-7" />
      <circle cx="7" cy="17.5" r="1.8" />
      <circle cx="17.5" cy="17.5" r="1.8" />
    </>
  ),
  pallet: (
    <>
      <path d="M5 4h14v9H5z" />
      <path d="M12 4v9" />
      <path d="M3 16h18M3 20h18M6 16v4M12 16v4M18 16v4" />
    </>
  ),
  waves: (
    <>
      <path d="M3 8c3-3 6 3 9 0s6 3 9 0" />
      <path d="M3 13c3-3 6 3 9 0s6 3 9 0" />
      <path d="M3 18c3-3 6 3 9 0s6 3 9 0" />
    </>
  ),
  plug: (
    <>
      <path d="M9 3v5M15 3v5" />
      <path d="M6 8h12v3a6 6 0 0 1-12 0z" />
      <path d="M12 17v4" />
    </>
  ),
  receipt: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  tasks: (
    <>
      <path d="M4 6l1.5 1.5L8 5" />
      <path d="M4 12l1.5 1.5L8 11" />
      <path d="M4 18l1.5 1.5L8 17" />
      <path d="M11 6h9M11 12h9M11 18h9" />
    </>
  ),
  package: (
    <>
      <path d="M4 8l8-4 8 4v8l-8 4-8-4z" />
      <path d="M4 8l8 4 8-4M12 12v8" />
      <path d="M8 6l8 4" />
    </>
  ),
  // رصيف: سقف وباب ورفّان
  dashboard: (
    <>
      <path d="M3 10.5 12 4l9 6.5" />
      <path d="M5 9v11h14V9" />
      <path d="M9 20v-6h6v6" />
    </>
  ),
  stock: (
    <>
      <path d="M3 7.5 12 3l9 4.5-9 4.5z" />
      <path d="M3 12l9 4.5 9-4.5" />
      <path d="M3 16.5 12 21l9-4.5" />
    </>
  ),
  catalog: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  locations: (
    <>
      <path d="M4 20V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v15" />
      <path d="M4 10h16M4 15h16M2 20h20" />
    </>
  ),
  labels: (
    <>
      <path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12" />
    </>
  ),
  members: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6" />
    </>
  ),
  setup: (
    <>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </>
  ),
  stores: (
    <>
      <path d="M4 9.5 5.5 4h13L20 9.5" />
      <path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" />
      <path d="M5.5 12v8h13v-8" />
    </>
  ),
  logout: (
    <>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M10 8l-4 4 4 4M6 12h10" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  scan: (
    <>
      <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
      <path d="M7 12h10" />
    </>
  ),
  kit: (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 12h18" />
    </>
  ),
  arrow: <path d="M15 6l-6 6 6 6" />,
  history: (
    <>
      <path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5" />
      <path d="M4 4v4.5h4.5M12 8v4l3 2" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  download: <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />,
  shield: (
    <>
      <path d="M12 3l7 3v5c0 4.4-3 8.2-7 10-4-1.8-7-5.6-7-10V6z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  box: (
    <>
      <path d="M4 8l8-4 8 4v8l-8 4-8-4z" />
      <path d="M4 8l8 4 8-4M12 12v8" />
    </>
  ),
  tag: (
    <>
      <path d="M3 12V4h8l9 9-8 8z" />
      <circle cx="7.5" cy="7.5" r="1.3" />
    </>
  ),
  report: (
    <>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M14 3v5h5M9 17v-3M12 17v-6M15 17v-4" />
    </>
  ),
};

export function Icon({ name, className = "size-5", ...rest }: { name: IconName } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}

/** علامة الإصدار: «المستودع» باب رصيف بطرد، و«منزلي» سقف بيت ذهبي فوق قِدر على ليل كحلي. */
export function BrandMark({ className = "size-8" }: { className?: string }) {
  if (EDITION.id === "accounting") {
    // «كايروس للمحاسبة»: ورقة حساب بخط ربح فيروزي ونقطة ذهبية على كحلي
    return (
      <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
        <rect width="32" height="32" rx="9" fill="#0E2A47" />
        <rect x="8" y="7" width="16" height="19" rx="3" fill="#F4F7F9" />
        <path d="M11.5 12h9M11.5 15.5h6" stroke="#0E2A47" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M11 21.5l3-2.6 2.4 1.8 4.6-4" fill="none" stroke="#14B8A6" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="23.5" cy="8.5" r="3" fill="#F6C567" />
      </svg>
    );
  }
  if (EDITION.id === "homeware") {
    return (
      <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
        <rect width="32" height="32" rx="9" fill="#0B1B37" />
        <path d="M6 14.5 16 7l10 7.5" fill="none" stroke="#ECB662" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M10 16.5h12v3a5.5 5.5 0 0 1-5.5 5.5h-1A5.5 5.5 0 0 1 10 19.5z" fill="#F4F1EA" />
        <path d="M7.5 17.5H10M22 17.5h2.5" stroke="#F4F1EA" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="16" cy="14.6" r="1.3" fill="#ECB662" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      {/* الهوية النهارية: مربع فيروزي (لون صلب: معرّف التدرج المكرر يختفي حين تكون أول نسخة مخفية)، سقف أبيض، وباب نعناعي */}
      <rect width="32" height="32" rx="9" fill="#0F766E" />
      <path d="M7 13.5 16 8l9 5.5V24H7z" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M11 24v-6.5h10V24" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinejoin="round" />
      <rect x="13.5" y="19.5" width="5" height="4.5" rx="0.8" fill="#99F6E4" />
    </svg>
  );
}
