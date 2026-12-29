// أيقونات غرفة التحكم: خط واحد (24×24، سماكة 1.7) — مرسومة هنا بلا مكتبة.
import type { SVGProps } from "react";

const P = {
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-3.8-3.8" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  edit: <path d="M5 19h3.5L18.500 9 15 5.500 5 15.500zM13 7.500l3.500 3.500" />,
  undo: <path d="M9 6.500 4.500 11 9 15.500M4.500 11H14a5 5 0 0 1 0 10h-2.500" />,
  send: <path d="M20 4 3.500 11l6.500 2.500L12.500 20z" />,
  back: <path d="m9.500 6 6 6-6 6" />,
  users: <><circle cx="9" cy="8.500" r="3.200" /><path d="M3 19.500c.4-3.600 2.800-5.300 6-5.300s5.600 1.700 6 5.300M16 5.700a3 3 0 0 1 0 5.700M18 14.500c1.900.7 2.900 2.300 3.100 5" /></>,
  card: <path d="M3.500 6h17v12h-17zM3.500 10h17M7 14.500h4" />,
  grid: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />,
  form: <path d="M5 4h14v16H5zM8 8.500h8M8 12h8M8 15.500h5" />,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.500V12l3 2" /></>,
  wish: <path d="M12 3.500l2.500 5.200 5.700.8-4.100 4 1 5.700L12 16.500l-5.100 2.700 1-5.700-4.100-4 5.700-.8z" />,
  person: <><circle cx="12" cy="8" r="3.700" /><path d="M4.500 20c.6-4 3.600-6 7.500-6s6.900 2 7.500 6" /></>,
  chat: <path d="M4 5h16v11.500H9.500L5 20.500v-4H4z" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  dial: <><circle cx="12" cy="12" r="8.500" /><path d="M12 12V6.500M12 3.500V5M20.500 12H19M12 20.500V19M3.500 12H5" /></>,
  more: <><circle cx="6" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="18" cy="12" r="1.2" /></>,
  exit: <path d="M14 4.500H5.500v15H14M10.500 12H20M16.500 8.500 20 12l-3.500 3.500" />,
  sound: <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11" />,
  mute: <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5" />,
  grip: <><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>,
  up: <path d="m6 14.500 6-6 6 6" />,
  down: <path d="m6 9.500 6 6 6-6" />,
  lock: <><rect x="5.500" y="10.500" width="13" height="9" rx="1.500" /><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500" /></>,
  phone: <path d="M12 3.500a8.500 8.500 0 0 0-7.300 12.800L3.500 20.500l4.300-1.100A8.500 8.500 0 1 0 12 3.500zM9 8.500c-.3 3 2.500 6 6 6.200l.8-1.700-2-1.100-.9.800c-1-.4-1.700-1.100-2.100-2.100l.8-.9-1-1.900z" />,
  device: <path d="M4 5h16v10.500H4zM2.500 19h19M9.500 15.500v3.500M14.500 15.500v3.500" />,
  store: <path d="M4 10 5.500 4.500h13L20 10M5 10v9.500h14V10M4 10a2.700 2.700 0 0 0 5.300 0 2.700 2.700 0 0 0 5.400 0A2.700 2.700 0 0 0 20 10M10 19.500V15h4v4.500" />,
} as const;

export type KxIconName = keyof typeof P;

export function KxIcon({ name, ...rest }: { name: KxIconName } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {P[name]}
    </svg>
  );
}

/** علامة كايروس: موجتا الشعار، سماوية وذهبية. */
export function KairosMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 32" width="40" height="32" fill="none" strokeLinecap="round" strokeWidth={3.6} aria-hidden="true" className={className}>
      <path d="M3 27C9 18 21 21 28 13c3-3.400 4.500-6.500 5-10" stroke="#68b3c9" />
      <path d="M7 29.500C15 24 26 25 32.500 17c2.400-3 3.900-5.900 4.500-9" stroke="#f1c682" />
    </svg>
  );
}
