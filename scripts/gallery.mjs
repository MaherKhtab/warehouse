// قوالب المهن خارج الخادم، من مكوّنات الموقع نفسها (scripts/gallery/):
//   npm run gallery -- covers                    ← صور الغلاف في public/templates/covers (تحتاج Chrome على الجهاز)
//   AD_PHONE=… npm run gallery -- ads <مجلد>     ← صور الإعلان الممول 1080×1350 وصورة القصص 1080×1920
//   npm run gallery -- ../almustawda-gateway     ← صفحة لكل مهنة على GitHub Pages: لا تنام، ومعاينتها تظهر في واتساب
// يُعاد التشغيل بعد أي تعديل في template-gallery.ts أو مكوّنات gallery، ثم يُنشر مستودع البوابة.
// SUPPORT_WHATSAPP: رقم زر «أريد هذا القالب» بالصيغة الدولية. بلا رقم يبقى زر التجربة وحده.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { build } from "vite";

const GATEWAY = (process.env.GATEWAY_URL ?? "https://maherkhtab.github.io/almustawda").replace(/\/$/, "");
const APP = (process.env.APP_URL ?? "https://warehouse-l0k6.onrender.com").replace(/\/$/, "");
const root = fileURLToPath(new URL("..", import.meta.url));
const here = path.join(root, "scripts/gallery");
const covers = path.join(root, "public/templates/covers");
const tmp = mkdtempSync(path.join(tmpdir(), "kairos-gallery-"));

const [target, folder] = process.argv.slice(2);
if (!target) throw new Error("حدّد: covers، أو مجلد مستودع البوابة");

/** حزمة واحدة بلا ملف إعداد: نفس مسارات الموقع (@/…)، و<a> بدل next/link. */
async function bundle(entry, ssr) {
  const outDir = path.join(tmp, ssr ? "server" : "client");
  await build({
    root,
    configFile: false,
    logLevel: "error",
    publicDir: false,
    cacheDir: path.join(tmp, "cache"),
    resolve: { alias: [{ find: /^@\//, replacement: `${path.join(root, "src").replaceAll("\\", "/")}/` }, { find: "next/link", replacement: path.join(here, "link.tsx") }] },
    define: { "process.env.NEXT_PUBLIC_APP_EDITION": '"warehouse"', "process.env.NEXT_PUBLIC_COMBINED": '"1"' },
    ssr: { noExternal: true },
    build: { outDir, ssr, target: ssr ? "node22" : "es2022", rolldownOptions: { input: path.join(here, entry), output: { entryFileNames: ssr ? "server.mjs" : "gallery-[hash].js" } } },
  });
  return path.join(outDir, readdirSync(outDir).find((f) => /\.m?js$/.test(f)));
}

async function css(fonts) {
  const file = path.join(here, "gallery.css");
  const compiler = await compile(readFileSync(file, "utf8").replaceAll("__FONTS__", fonts), { base: here, from: file, onDependency: () => {} });
  const sources = ["src/components/gallery/**/*.{ts,tsx}", "src/components/customization/**/*.tsx", "src/components/setup/FieldInput.tsx", "src/components/ui/{form.tsx,styles.ts}", "scripts/gallery/**/*.tsx"];
  const scanner = new Scanner({ sources: sources.map((pattern) => ({ base: root, pattern, negated: false })) });
  return optimize(compiler.build(scanner.scan()), { minify: true }).code;
}

const escape = (s) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

function html({ title, description, url, image, home, base, js, style, body, props }) {
  const [t, d] = [escape(title), escape(description)];
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${t} · كايروس</title>
<meta name="description" content="${d}" />
<meta name="theme-color" content="#08132d" />
<link rel="canonical" href="${url}" />
<meta property="og:type" content="website" />
<meta property="og:locale" content="ar_SA" />
<meta property="og:site_name" content="كايروس" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${image}" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${t}" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="icon" href="${base}/assets/icon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="${home}/assets/apple-icon.png" />
<link rel="preconnect" href="${APP}" />
<link rel="preload" href="${home}/assets/fonts/plex-arabic-400.woff2" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="${home}/assets/fonts/alexandria-arabic.woff2" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="${base}/assets/${style}" />
<script type="module" src="${base}/assets/${js}"></script>
</head>
<body class="min-h-dvh antialiased">
<div id="root" data-props="${escape(JSON.stringify(props))}">${body}</div>
</body>
</html>
`;
}

/** أقسام فوق بعضها في لقطة واحدة ثم تُقصّ: تشغيل Chrome مرة واحدة، بملف تعريف مؤقت لا يمس متصفح المستخدم. */
async function shoot(body, width, cuts, quality) {
  const { default: sharp } = await import("sharp");
  const chrome = process.env.CHROME ?? ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
  if (!chrome) throw new Error("Chrome غير موجود. حدّد مساره في CHROME");
  const style = await css(pathToFileURL(path.join(root, "src/app/fonts")).href);
  const page = path.join(tmp, "shoot.html");
  writeFileSync(page, `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>${style}\nhtml{font-size:16px}</style><body>${body}</body></html>`);
  const png = path.join(tmp, "shoot.png");
  const total = cuts.reduce((n, c) => n + c.height, 0);
  const flags = ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--allow-file-access-from-files", "--force-device-scale-factor=1", `--user-data-dir=${path.join(tmp, "chrome")}`, "--virtual-time-budget=4000"];
  execFileSync(chrome, [...flags, `--window-size=${width},${total + 200}`, `--screenshot=${png}`, pathToFileURL(page).href], { stdio: "ignore", timeout: 90_000 });
  let top = 0;
  for (const c of cuts) {
    mkdirSync(path.dirname(c.file), { recursive: true });
    await sharp(png).extract({ left: 0, top, width, height: c.height }).jpeg({ quality, mozjpeg: true }).toFile(c.file);
    top += c.height;
  }
  console.log(`${cuts.length} صورة في ${path.dirname(cuts[0].file)}`);
}
const logo = pathToFileURL(path.join(here, "kairos.svg")).href;

async function makePages(server, dir) {
  if (!existsSync(path.join(dir, "index.html"))) throw new Error(`${dir} ليس مجلد مستودع البوابة`);
  const phone = (process.env.SUPPORT_WHATSAPP ?? "").replace(/\D/g, "") || null;
  const out = path.join(dir, "templates");
  const assets = path.join(out, "assets");
  // مجلد templates كله من ناتج هذا السكربت: يُبنى من جديد فلا تبقى مهنة حُذفت ولا نسخة قديمة
  rmSync(out, { recursive: true, force: true });
  mkdirSync(assets, { recursive: true });

  const client = await bundle("client.tsx", false);
  const js = path.basename(client);
  cpSync(client, path.join(assets, js));
  const sheet = await css("../../assets/fonts");
  const style = `gallery-${createHash("sha256").update(sheet).digest("hex").slice(0, 8)}.css`;
  writeFileSync(path.join(assets, style), sheet);
  cpSync(path.join(here, "kairos.svg"), path.join(assets, "kairos.svg"));
  cpSync(path.join(root, "public/icon.svg"), path.join(assets, "icon.svg"));
  cpSync(covers, path.join(out, "covers"), { recursive: true });
  for (const f of ["alexandria-arabic.woff2", "alexandria-latin.woff2", "alexandria-OFL.txt"]) cpSync(path.join(root, "src/app/fonts", f), path.join(dir, "assets/fonts", f));

  const home = new URL(GATEWAY).pathname.replace(/\/$/, "");
  const base = `${home}/templates`;
  for (const trade of server.TRADES) {
    const site = { base, app: APP, phone };
    const { title, description, cover } = server.meta(trade);
    const folder = trade ? path.join(out, trade) : out;
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "index.html"), html({ title, description, url: `${GATEWAY}/templates/${trade ? `${trade}/` : ""}`, image: `${GATEWAY}${cover}`, home, base, js, style, body: server.page(trade, site), props: { trade, site } }));
  }
  console.log(`${server.TRADES.length} صفحة في ${out}${phone ? "" : "\nتنبيه: بلا SUPPORT_WHATSAPP، فلا زر واتساب فيها"}`);
}

try {
  const server = await import(pathToFileURL(await bundle("server.tsx", true)).href);
  if (target === "covers") await shoot(server.covers(logo), 1200, server.TRADES.map((id) => ({ file: path.join(covers, `${id ?? "all"}.jpg`), height: 630 })), 84);
  else if (target === "ads") {
    if (!folder || !process.env.AD_PHONE) throw new Error("ads تحتاج مجلداً، ورقم واتساب كما يُكتب على الصورة في AD_PHONE");
    await shoot(server.ads(logo, process.env.AD_PHONE), 1080, server.adSizes.map((a) => ({ file: path.join(folder, `${a.file}.jpg`), height: a.height })), 93);
  }
  else await makePages(server, path.resolve(target));
} finally {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
