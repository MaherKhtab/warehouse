// يولّد أيقونات الإصدارات الثلاثة وصور المشاركة بهوية «كايروس ليلي / التدفّق الحيّ» من src/core/brand-marks.json:
//   node scripts/brand.mjs
import fs from "node:fs";
import sharp from "sharp";
const MARKS = JSON.parse(fs.readFileSync("src/core/brand-marks.json", "utf8"));
const E = {
  warehouse: { dir: "public", og: "public/og-cover.jpg", accent: "#85D7DF", name: "المستودع", line: "كل قطعة في مكانها الصحيح", sub: "مسح · صوت · جرد · دون إنترنت" },
  homeware: { dir: "public/brand/homeware", og: "public/brand/homeware/og.jpg", accent: "#F4998A", name: "منزلي", line: "آلاف الأصناف الصغيرة تحت السيطرة", sub: "أطقم · ألوان · أجهزة بالكفالة" },
  accounting: { dir: "public/brand/accounting", og: "public/brand/accounting/og.jpg", accent: "#7FDCB0", name: "كايروس للمحاسبة", line: "حسابات محلّك بالليرة والدولار", sub: "فواتير · شيكات · أقساط · نقطة بيع" },
  alhadi: { dir: "public/brand/alhadi", og: "public/brand/alhadi/og.jpg", accent: "#A9C1DB", name: "مركز الهادي", line: "قطع الدراجات النارية بأقسامها الأربعة", sub: "كهربا · ميكانيك · إكسسوارات · قطع خارجية" },
};
const GOLD = "#F1C682";

/** الرسم: مسارات تصبّ في حلقة القياس من اليمين وتخرج يساراً (زخرفة بلا أرقام). */
function flow(accent, id) {
  const [cx, cy, R] = [330, 330, 118];
  let s = "";
  const lane = (x, y, w, gold) => {
    const dir = Math.sign(x - cx);
    const d = `M${x} ${y}C${x - dir * 120} ${y} ${cx + dir * (R + 110)} ${cy + (y - cy) * 0.2} ${cx + dir * R} ${cy + (y - cy) * 0.2}`;
    s += `<path d="${d}" fill="none" stroke="${accent}" stroke-opacity=".12" stroke-width="${w * 2}"/><path d="${d}" fill="none" stroke="${accent}" stroke-opacity=".2" stroke-width="${w}"/>`;
    for (let i = 1; i < 10; i++) {
      const t = i / 10;
      const u = 1 - t;
      const P = [[x, y], [x - dir * 120, y], [cx + dir * (R + 110), cy + (y - cy) * 0.2], [cx + dir * R, cy + (y - cy) * 0.2]];
      const at = (k) => u ** 3 * P[0][k] + 3 * u * u * t * P[1][k] + 3 * u * t * t * P[2][k] + t ** 3 * P[3][k];
      s += `<circle cx="${at(0).toFixed(1)}" cy="${(at(1) + ((i * 37) % 10) - 5).toFixed(1)}" r="${gold && i % 2 ? 5 : 3.6}" fill="${gold && i % 2 ? GOLD : accent}"/>`;
    }
  };
  lane(620, 130, 20, true);
  lane(620, 330, 30, true);
  lane(620, 530, 14, false);
  lane(20, 210, 26, true);
  lane(20, 450, 14, false);
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    const major = i % 9 === 0;
    const o = major ? R * 1.12 : R * 1.06;
    s += `<line x1="${cx + Math.cos(a) * R}" y1="${cy + Math.sin(a) * R}" x2="${cx + Math.cos(a) * o}" y2="${cy + Math.sin(a) * o}" stroke="${major ? GOLD : accent}" stroke-opacity="${major ? 1 : 0.5}" stroke-width="${major ? 3 : 1.5}"/>`;
  }
  const glyph = MARKS[id].slice(MARKS[id].indexOf("<circle"));
  return `${s}<circle cx="${cx}" cy="${cy}" r="${R * 0.98}" fill="#060E22"/><g transform="translate(${cx - 16 * 11} ${cy - 16 * 11}) scale(11)">${glyph}</g>`;
}

const only = process.argv[2]; // node scripts/brand.mjs alhadi → إصدار واحد
for (const [id, e] of Object.entries(E)) {
  if (only && id !== only) continue;
  fs.mkdirSync(e.dir, { recursive: true });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${MARKS[id]}</svg>`;
  fs.writeFileSync(`${e.dir}/icon.svg`, svg + "\n");
  const buf = Buffer.from(svg);
  for (const [n, s] of [["icon-192", 192], ["icon-512", 512], ["apple-icon", 180]]) await sharp(buf, { density: 1200 }).resize(s, s).png().toFile(`${e.dir}/${n}.png`);
  const mask = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#060E22"/><g transform="translate(3.2 3.2) scale(.8)">${MARKS[id]}</g></svg>`;
  await sharp(Buffer.from(mask), { density: 1200 }).resize(512, 512).png().toFile(`${e.dir}/icon-maskable-512.png`);
  const font = `font-family="Alexandria, 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma" direction="rtl" text-anchor="start"`;
  const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#08132D"/>${flow(e.accent, id)}<defs><linearGradient id="f"><stop offset="0" stop-color="#08132D"/><stop offset=".1" stop-color="#08132D" stop-opacity="0"/><stop offset=".86" stop-color="#08132D" stop-opacity="0"/><stop offset="1" stop-color="#08132D"/></linearGradient></defs><rect x="10" y="90" width="620" height="470" fill="url(#f)"/>
<text x="1130" y="${id === "accounting" ? 282 : 296}" ${font} font-weight="700" font-size="${id === "accounting" ? 58 : 108}" fill="#EEF3FA">${e.name}</text>
<text x="1130" y="372" ${font} font-weight="600" font-size="32" fill="${GOLD}">${e.line}</text>
<text x="1130" y="426" ${font} font-size="25" fill="#B3C3D8">${e.sub}</text></svg>`;
  await sharp(Buffer.from(og)).jpeg({ quality: 90 }).toFile(e.og);
}
console.log("ok");
