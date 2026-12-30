import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { COMBINED } from "@/core/edition";
import { GALLERY } from "@/core/template-gallery";
import { TradeView } from "@/components/gallery/TradeView";
import { trialEntry, trialPath } from "@/components/gallery/links";
import { pageMeta } from "../meta";

type Props = { params: Promise<{ trade: string }> };
const find = async ({ params }: Props) => {
  const { trade } = await params;
  return GALLERY.find((t) => t.id === trade) ?? notFound();
};

export const generateStaticParams = () => GALLERY.map((t) => ({ trade: t.id }));
export const generateMetadata = async (props: Props): Promise<Metadata> => pageMeta(await find(props));

export default async function TradePage(props: Props) {
  const t = await find(props);
  const phone = (process.env.SUPPORT_WHATSAPP ?? "").replace(/\D/g, "");
  // الأقسام الثلاثة على خدمة واحدة: التجربة تُفتح في قسم هذه المهنة
  const trial = COMBINED ? trialEntry(t) : trialPath(t);
  return <TradeView key={t.id} id={t.id} at="/templates/*" phone={phone || null} trial={trial} api="/api/gallery" />;
}
