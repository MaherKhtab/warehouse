// رمز كل قسم بخط أيقونات التطبيق نفسه (24، سماكة 1.7): برق، مكبس، خوذة، مرآة.
import type { PartSection } from "@/core/parts-sections";

const DRAWN: Readonly<Record<PartSection, React.ReactNode>> = {
  "كهربا": <path d="M13 3 5.5 13.5H11L10 21l8.500-11H13z" />,
  "ميكانيك": <><path d="M7 3.500h10V11H7zM7 6h10M10.300 11l-.8 5M13.700 11l.8 5" /><circle cx="12" cy="18" r="2.800" /></>,
  "إكسسوارات وزينة": <path d="M4 13.500a8 8 0 0 1 16 0v4A1.500 1.500 0 0 1 18.500 19H9.500L7.500 16H5.500A1.500 1.500 0 0 1 4 14.500zM20 11.500h-7.500v3H20" />,
  "قطع خارجية": <path d="M6 4.500h9.500a4.500 4.500 0 0 1 0 9H9A4.500 4.500 0 0 1 4.500 9V6A1.500 1.500 0 0 1 6 4.500zM11 13.500 9.500 20M6.500 20h6" />,
};

export function PartIcon({ section, className = "size-5" }: { section: PartSection; className?: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">{DRAWN[section]}</svg>;
}
