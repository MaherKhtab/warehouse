// يولّد أيقونات «منزلي» وصورة المشاركة من public/brand/homeware/icon.svg:
//   node scripts/brand-homeware.mjs public/brand/homeware
import fs from "node:fs";
import sharp from "sharp";
const out = process.argv[2];
const mark = fs.readFileSync(out + "/icon.svg", "utf8");
const inner = mark.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
// أيقونة قابلة للقص (maskable): خلفية كاملة والعلامة في المنطقة الآمنة 80%
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0B1B37"/><g transform="translate(3.2 3.2) scale(0.8)">${inner.replace('<rect width="32" height="32" rx="9" fill="#0B1B37"/>', "")}</g></svg>`;
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<defs>
 <linearGradient id="glow" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#0D2347"/><stop offset=".5" stop-color="#081631"/><stop offset="1" stop-color="#050D20"/></linearGradient><radialGradient id="orbA" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#1F5FAE" stop-opacity=".55"/><stop offset="1" stop-color="#1F5FAE" stop-opacity="0"/></radialGradient><radialGradient id="orbB" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#C98A3A" stop-opacity=".4"/><stop offset="1" stop-color="#C98A3A" stop-opacity="0"/></radialGradient>
 <linearGradient id="pot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D2693B"/><stop offset="1" stop-color="#8E3A19"/></linearGradient>
 <linearGradient id="steel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8C96A3"/><stop offset=".45" stop-color="#E9EDF1"/><stop offset="1" stop-color="#7B8590"/></linearGradient>
</defs>
<rect width="1200" height="630" fill="url(#glow)"/><circle cx="160" cy="80" r="420" fill="url(#orbA)"/><circle cx="1080" cy="600" r="380" fill="url(#orbB)"/>
<g transform="translate(30 140) scale(0.7)"><ellipse cx="420" cy="494" rx="400" ry="34" fill="#000" opacity=".28"/>
<!-- طاجن/قدر -->
<rect x="150" y="330" width="250" height="160" rx="70" fill="url(#pot)"/>
<rect x="135" y="318" width="280" height="30" rx="15" fill="#B4532A"/>
<rect x="250" y="292" width="50" height="22" rx="11" fill="#7A3115"/>
<rect x="110" y="360" width="40" height="16" rx="8" fill="#7A3115"/><rect x="400" y="360" width="40" height="16" rx="8" fill="#7A3115"/>
<!-- صحون مرصوصة -->
<g fill="#FFFFFF" stroke="#E6D3C2" stroke-width="3"><ellipse cx="495" cy="495" rx="80" ry="20"/><ellipse cx="495" cy="478" rx="80" ry="20"/><ellipse cx="495" cy="461" rx="80" ry="20"/><ellipse cx="495" cy="444" rx="80" ry="20"/></g>
<!-- غلاية -->
<g transform="translate(70 0)"><path d="M560 420 q10-120 70-130 h20 q60 10 70 130 z" fill="url(#steel)"/>
<rect x="555" y="415" width="170" height="78" rx="18" fill="url(#steel)"/>
<path d="M720 330 q50 10 40 80" fill="none" stroke="#2B2F36" stroke-width="16" stroke-linecap="round"/>
<rect x="615" y="272" width="50" height="22" rx="10" fill="#2B2F36"/></g></g>
<g transform="translate(980 90) scale(4.2)">${inner}</g>
<text x="1110" y="390" text-anchor="start" font-family="Segoe UI, Tahoma, Arial" font-weight="700" font-size="88" fill="#FFFFFF" direction="rtl">منزلي</text>
<text x="1110" y="448" text-anchor="start" font-family="Segoe UI, Tahoma, Arial" font-size="30" fill="#F6D28F" direction="rtl">آلاف الأصناف الصغيرة… تحت السيطرة</text>
<text x="1110" y="494" text-anchor="start" font-family="Segoe UI, Tahoma, Arial" font-size="23" fill="#AEB9CC" direction="rtl">أطقم · ألوان · أجهزة بالكفالة · حتى دون إنترنت</text>
</svg>`;
await (async () => {
  const svg = Buffer.from(mark);
  await sharp(svg, { density: 1200 }).resize(192, 192).png().toFile(out + "/icon-192.png");
  await sharp(svg, { density: 1200 }).resize(512, 512).png().toFile(out + "/icon-512.png");
  await sharp(svg, { density: 1200 }).resize(180, 180).png().toFile(out + "/apple-icon.png");
  await sharp(Buffer.from(maskable), { density: 1200 }).resize(512, 512).png().toFile(out + "/icon-maskable-512.png");
  await sharp(Buffer.from(og)).jpeg({ quality: 86 }).toFile(out + "/og.jpg");
  console.log("ok");
})();
