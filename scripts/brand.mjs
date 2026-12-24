// يولّد أيقونات الإصدارات الثلاثة وصور المشاركة بهوية «الرسم المفكَّك» من src/core/brand-marks.json:
//   node scripts/brand.mjs
import fs from "node:fs";
import sharp from "sharp";
const MARKS = JSON.parse(fs.readFileSync("src/core/brand-marks.json", "utf8"));
const E = {
  warehouse: { dir: "public", og: "public/og-cover.jpg", ink: ["#5C7CFF", "#2346FF", "#1A36CC"], name: "المستودع", line: "كل قطعة في مكانها الصحيح", sub: "مسح · صوت · جرد · دون إنترنت" },
  homeware: { dir: "public/brand/homeware", og: "public/brand/homeware/og.jpg", ink: ["#FF7A45", "#D63F12", "#B93A12"], name: "منزلي", line: "آلاف الأصناف الصغيرة تحت السيطرة", sub: "أطقم · ألوان · أجهزة بالكفالة" },
  accounting: { dir: "public/brand/accounting", og: "public/brand/accounting/og.jpg", ink: ["#2FC48D", "#08805A", "#07734F"], name: "كايروس للمحاسبة", line: "حسابات محلّك بالليرة والدولار", sub: "فواتير · شيكات · أقساط · نقطة بيع" },
};
const C = Math.cos(Math.PI / 6);
const P = (x, y, z) => `${((x - y) * C).toFixed(1)},${((x + y) / 2 - z).toFixed(1)}`;
const poly = (pts, fill) => `<polygon points="${pts.join(" ")}" fill="${fill}" stroke="#0B1220" stroke-width="2" stroke-linejoin="round"/>`;
const box = (x, y, z, w, d, h, f) =>
  poly([P(x, y + d, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x, y + d, z)], f[0]) +
  poly([P(x + w, y, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x + w, y, z)], f[2]) +
  poly([P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)], f[1]);
const plate = (z) => box(0, 0, z - 9, 240, 170, 9, ["#E4E9F3", "#FFFFFF", "#CFD6E6"]);
function scene(ink) {
  const paper = ["#E4E9F3", "#FFFFFF", "#CFD6E6"];
  const heights = [34, 60, 22, 48, 28, 74, 40, 18];
  let goods = "";
  heights.forEach((h, i) => (goods += box(14 + (i % 4) * 56, 16 + Math.floor(i / 4) * 78, 340, 42, 58, h, i === 5 ? ink : paper)));
  const flows = [46, 30, 62].map((h, i) => box(18 + i * 74, 40, 170, 54, 88, h, i === 2 ? ink : paper)).join("");
  const rows = [0.9, 0.55, 0.75, 0.35].map((w, i) => { const y = 26 + i * 38; const [a, b] = [P(18, y, 0), P(18 + 200 * w, y, 0)].map((p) => p.split(",")); return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${ink[1]}" stroke-width="5" stroke-linecap="round"/>`; }).join("");
  const guides = [[0, 170], [240, 170], [240, 0]].map(([x, y]) => { const [a, b] = [P(x, y, 331), P(x, y, 0)].map((p) => p.split(",")); return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#0B1220" stroke-width="1.6" stroke-dasharray="6 7" opacity=".45"/>`; }).join("");
  return guides + plate(0) + rows + plate(170) + flows + plate(340) + goods;
}
for (const [id, e] of Object.entries(E)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${MARKS[id]}</svg>`;
  fs.writeFileSync(`${e.dir}/icon.svg`, svg + "\n");
  const buf = Buffer.from(svg);
  for (const [n, s] of [["icon-192", 192], ["icon-512", 512], ["apple-icon", 180]]) await sharp(buf, { density: 1200 }).resize(s, s).png().toFile(`${e.dir}/${n}.png`);
  const mask = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0B1220"/><g transform="translate(3.2 3.2) scale(.8)">${MARKS[id]}</g></svg>`;
  await sharp(Buffer.from(mask), { density: 1200 }).resize(512, 512).png().toFile(`${e.dir}/icon-maskable-512.png`);
  const font = `font-family="Alexandria, 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma" direction="rtl" text-anchor="start"`;
  const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><defs><pattern id="g" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="#0B1220" stroke-opacity=".07"/></pattern></defs>
<rect width="1200" height="630" fill="#fff"/><rect width="1200" height="630" fill="url(#g)"/><g transform="translate(245 405) scale(.92)">${scene(e.ink)}</g>
<g transform="translate(1040 96) scale(2.9)">${MARKS[id]}</g>
<text x="1130" y="${id === "accounting" ? 312 : 330}" ${font} font-weight="700" font-size="${id === "accounting" ? 74 : 112}" fill="#0B1220">${e.name}</text>
<text x="1130" y="398" ${font} font-weight="600" font-size="36" fill="${e.ink[1]}">${e.line}</text>
<text x="1130" y="456" ${font} font-size="26" fill="#3A475F">${e.sub}</text></svg>`;
  await sharp(Buffer.from(og)).jpeg({ quality: 88 }).toFile(e.og);
}
console.log("ok");
