// رمز كل مهنة: رسم واحد بخطّين، سماوي لجسم الشيء وذهبي لما يميّزه. تُرسم بأي حجم: القائمة، والغلاف، وصور الإعلان.
import type { ReactNode } from "react";

const DRAWN: Readonly<Record<string, readonly [body: ReactNode, mark: ReactNode]>> = {
  clothing: [
    <path key="b" d="M23 11 9 18l4 12 7-3v26h24V27l7 3 4-12-14-7c-1.5 4-5 6-9 6s-7.500-2-9-6Z" />,
    <path key="m" d="M32 17v36M37 30h4v5h-4zM32 25h.01M32 33h.01M32 41h.01" />,
  ],
  food: [
    <path key="b" d="M19 20h26c3 3 5 6 5 10v19a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5V30c0-4 2-7 5-10Z" />,
    <path key="m" d="M17 10h30v10H17zM14 33h36M14 45h36M32 35.500c-3 1.500-4 4-2.500 7 3.500 0 5.500-2.500 5-6.500" />,
  ],
  "auto-parts": [
    <path key="b" d="M30 9a23 23 0 1 0 23 26h-9a14 14 0 1 1-13-17ZM30 24a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z" />,
    <path key="m" d="M36 8a24 24 0 0 1 19 21h-9.500A15 15 0 0 0 36 18ZM30 32h.01M19 24l.01.01M19 40l.01.01M36 45l.01.01" />,
  ],
  "moto-parts": [
    <path key="b" d="M13 34a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM51 34a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM24 36h16v9a4 4 0 0 1-4 4h-8a4 4 0 0 1-4-4ZM25 22h15c3 0 5 3 5 6l-3 5H27c-3 0-5-3-5-6Z" />,
    <path key="m" d="M51 44 42 15h-7M42 15l6-1M22 26H7c0 5 4 7 9 7h8M13 44h.01M51 44h.01M24 49H8M28 40h8M28 44h8" />,
  ],
  phones: [
    <path key="b" d="M22 8h20a4 4 0 0 1 4 4v40a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4Z" />,
    <path key="m" d="M29 13h6M25 23v12M29 23v12M33 23v12M36.500 23v12M40 23v12M25 42h9M25 47h14" />,
  ],
  building: [
    <path key="b" d="M8 42h23v12H8zM33 42h23v12H33zM20 28h24v12H20z" />,
    <path key="m" d="M14 24 32 9l18 15M32 9v7M13 48h4M38 48h4M26 34h4" />,
  ],
  beauty: [
    <path key="b" d="M20 27h24a6 6 0 0 1 6 6v17a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5V33a6 6 0 0 1 6-6Z" />,
    <path key="m" d="M26 19h12v8H26zM28 11h8v8h-8zM42 13h6M48 9l5-2M48 17l5 2M14 41c6-3 12 3 18 0s12-3 18 0" />,
  ],
  distribution: [
    <path key="b" d="M6 16h31v30H6zM37 25h11l10 11v10H37z" />,
    <path key="m" d="M17 41a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM47 41a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM43 30h4.500l5 6H43zM14 24h15M14 31h9" />,
  ],
  homeware: [
    <path key="b" d="M12 27h40v19a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8ZM12 33H6v6h6M52 33h6v6h-6" />,
    <path key="m" d="M10 27h44M16 27c1-7 7-11 16-11s15 4 16 11M32 16v-5M28.500 11h7" />,
  ],
  appliances: [
    <path key="b" d="M16 8h32a4 4 0 0 1 4 4v40a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4Z" />,
    <path key="m" d="M12 20h40M18 14h8M44 14h.01M32 26a12 12 0 1 0 0 24 12 12 0 0 0 0-24ZM21 39c4-3 7 3 11 0s7-3 11 0" />,
  ],
  furnishing: [
    <path key="b" d="M14 29V19a7 7 0 0 1 7-7h22a7 7 0 0 1 7 7v10M12 28a5 5 0 0 1 5 5v6h30v-6a5 5 0 1 1 8 4v12H9V37a5 5 0 0 1 3-9Z" />,
    <path key="m" d="M32 12v27M14 49v5M50 49v5M38 22h7M41.500 18.500v7" />,
  ],
};

export function Emblem({ id, className = "size-12" }: { id: string; className?: string }) {
  const [body, mark] = DRAWN[id]!;
  return (
    <svg viewBox="0 0 64 64" fill="none" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <g className="fill-brand-500/15 stroke-brand-500">{body}</g>
      <g className="stroke-gold">{mark}</g>
    </svg>
  );
}
