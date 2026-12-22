// يولّد أيقونات «كايروس للمحاسبة» وصورة المشاركة من public/brand/accounting/icon.svg:
//   node scripts/brand-accounting.mjs public/brand/accounting
import fs from "node:fs";
import sharp from "sharp";
const out = process.argv[2];
const mark = fs.readFileSync(out + "/icon.svg", "utf8");
const inner = mark.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0E2A47"/><g transform="translate(3.2 3.2) scale(0.8)">${inner.replace('<rect width="32" height="32" rx="9" fill="#0E2A47"/>', "")}</g></svg>`;
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#123b63"/><stop offset="1" stop-color="#0a1f36"/></linearGradient>
<radialGradient id="a" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#14B8A6" stop-opacity=".45"/><stop offset="1" stop-color="#14B8A6" stop-opacity="0"/></radialGradient>
<radialGradient id="b" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#F6C567" stop-opacity=".35"/><stop offset="1" stop-color="#F6C567" stop-opacity="0"/></radialGradient></defs>
<rect width="1200" height="630" fill="url(#bg)"/><circle cx="140" cy="120" r="380" fill="url(#a)"/><circle cx="1100" cy="620" r="360" fill="url(#b)"/>
<g transform="translate(90 150) rotate(-6)"><rect width="300" height="340" rx="28" fill="#FFFFFF"/>
<rect x="30" y="40" width="160" height="16" rx="8" fill="#0E2A47" opacity=".85"/><rect x="30" y="86" width="240" height="12" rx="6" fill="#CBD5E1"/><rect x="30" y="116" width="200" height="12" rx="6" fill="#CBD5E1"/><rect x="30" y="146" width="220" height="12" rx="6" fill="#CBD5E1"/>
<path d="M30 270 l70-55 55 38 115-90" fill="none" stroke="#14B8A6" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/></g>
<g transform="translate(330 330) rotate(4)"><rect width="230" height="140" rx="24" fill="#14B8A6"/><text x="200" y="62" text-anchor="end" font-family="Segoe UI, Tahoma, Arial" font-size="24" fill="#E6FFFA">صندوق الدولار</text><text x="200" y="112" text-anchor="end" font-family="Segoe UI, Tahoma, Arial" font-weight="700" font-size="40" fill="#FFFFFF">$ 1,250</text></g>
<g transform="translate(980 110) scale(4.4)">${inner}</g>
<text x="1110" y="380" text-anchor="start" font-family="Segoe UI, Tahoma, Arial" font-weight="700" font-size="76" fill="#FFFFFF" direction="rtl">كايروس للمحاسبة</text>
<text x="1110" y="440" text-anchor="start" font-family="Segoe UI, Tahoma, Arial" font-size="32" fill="#99F6E4" direction="rtl">حسابات محلّك بالليرة والدولار</text>
<text x="1110" y="490" text-anchor="start" font-family="Segoe UI, Tahoma, Arial" font-size="24" fill="#B8C6D6" direction="rtl">فواتير · شيكات · أقساط · واتساب · بصوتك</text>
</svg>`;
const svg = Buffer.from(mark);
await sharp(svg, { density: 1200 }).resize(192, 192).png().toFile(out + "/icon-192.png");
await sharp(svg, { density: 1200 }).resize(512, 512).png().toFile(out + "/icon-512.png");
await sharp(svg, { density: 1200 }).resize(180, 180).png().toFile(out + "/apple-icon.png");
await sharp(Buffer.from(maskable), { density: 1200 }).resize(512, 512).png().toFile(out + "/icon-maskable-512.png");
await sharp(Buffer.from(og)).jpeg({ quality: 86 }).toFile(out + "/og.jpg");
console.log("ok");