import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { galleryMeta } from "@/components/gallery/meta";
import { GALLERY } from "@/core/template-gallery";
import { Ads, adSizes, Cover, StaticPage, type Site } from "./page";

export const TRADES: readonly (string | null)[] = [null, ...GALLERY.map((t) => t.id)];
export const meta = (trade: string | null) => galleryMeta(GALLERY.find((t) => t.id === trade) ?? null);
export const page = (trade: string | null, site: Site) => renderToString(<StaticPage trade={trade} site={site} />);
export const covers = (logo: string) => renderToStaticMarkup(<>{TRADES.map((id) => <Cover key={id} trade={id} logo={logo} />)}</>);
export const ads = (logo: string, phone: string) => renderToStaticMarkup(<Ads logo={logo} phone={phone} />);
export { adSizes };
