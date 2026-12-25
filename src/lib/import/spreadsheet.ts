// قراءة جداول الأصناف من ملف CSV أو Excel (.xlsx) في المتصفح — بلا مكتبات خارجية.
// ‏.xlsx هو ملف ZIP فيه XML: نقرأ الفهرس المركزي، ونفك الضغط بـ DecompressionStream("deflate-raw")
// (متاح في المتصفحات الحديثة وفي Node 18+ فيُختبر في vitest)، ثم نقرأ الورقة الأولى والنصوص المشتركة.
// لا يُنفَّذ أي محتوى من الملف: نصوص فقط، والتحقق الكامل على الخادم.

export type Grid = string[][];

/** CSV بمعيار RFC 4180: علامات اقتباس، فواصل داخل الخلايا، وأسطر جديدة داخل الاقتباس. يكتشف ; أو , أو Tab. */
export function parseCsv(text: string): Grid {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = [",", ";", "\t"].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ",");
  const rows: Grid = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// ── ZIP ──

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  offset: number;
}

function readEntries(buf: Uint8Array): ZipEntry[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // نهاية الفهرس المركزي: التوقيع 0x06054b50 في آخر 64KB تقريباً
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("ليس ملف Excel صالحاً (.xlsx)");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("ملف Excel تالف");
    const method = dv.getUint16(p + 10, true);
    const compressedSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const offset = dv.getUint32(p + 42, true);
    entries.push({ name: dec.decode(buf.subarray(p + 46, p + 46 + nameLen)), method, compressedSize, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function entryText(buf: Uint8Array, e: ZipEntry): Promise<string> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const nameLen = dv.getUint16(e.offset + 26, true);
  const extraLen = dv.getUint16(e.offset + 28, true);
  const start = e.offset + 30 + nameLen + extraLen;
  const data = buf.slice(start, start + e.compressedSize);
  if (e.method === 0) return new TextDecoder().decode(data);
  if (e.method !== 8) throw new Error("ضغط غير مدعوم في ملف Excel");
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).text();
}

// ── XML بسيط (عناصر ونصوص فقط) ──

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? ""),
  );
}

/** نصوص الخلايا المشتركة (sharedStrings.xml): كل <si> نص واحد قد يتوزع على عدة <t>. */
function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const si of xml.match(/<si\b[\s\S]*?<\/si>/g) ?? []) {
    const parts = [...si.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1] ?? ""));
    out.push(parts.join(""));
  }
  return out;
}

/** «C12» → رقم العمود 2 (من صفر). */
function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sheetGrid(xml: string, strings: readonly string[]): Grid {
  const rows: Grid = [];
  for (const rowXml of xml.match(/<row\b[\s\S]*?<\/row>/g) ?? []) {
    const row: string[] = [];
    for (const m of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = m[1] ?? "";
      const body = m[2] ?? "";
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const type = /\bt="(\w+)"/.exec(attrs)?.[1];
      let value = "";
      if (type === "inlineStr") value = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unescapeXml(x[1] ?? "")).join("");
      else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (v !== undefined) value = type === "s" ? (strings[Number(v)] ?? "") : unescapeXml(v);
      }
      const col = ref ? columnIndex(ref) : row.length;
      while (row.length < col) row.push("");
      row[col] = value;
    }
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** الورقة الأولى من ملف .xlsx كجدول نصوص. */
export async function parseXlsx(bytes: ArrayBuffer | Uint8Array): Promise<Grid> {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const entries = readEntries(buf);
  const find = (name: string) => entries.find((e) => e.name === name);
  const workbook = find("xl/workbook.xml");
  const rels = find("xl/_rels/workbook.xml.rels");
  let sheetPath = "xl/worksheets/sheet1.xml";
  if (workbook && rels) {
    // الورقة الأولى حسب ترتيب المصنف (قد لا يكون اسمها sheet1)
    const wb = await entryText(buf, workbook);
    const rid = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(wb)?.[1];
    const relXml = await entryText(buf, rels);
    const target = rid ? new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(relXml)?.[1] : undefined;
    if (target) sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  }
  const sheet = find(sheetPath) ?? entries.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name));
  if (!sheet) throw new Error("لا توجد ورقة بيانات في ملف Excel");
  const sst = find("xl/sharedStrings.xml");
  const strings = sst ? sharedStrings(await entryText(buf, sst)) : [];
  return sheetGrid(await entryText(buf, sheet), strings);
}

/** يقرأ ملفاً (CSV أو xlsx) حسب امتداده/توقيعه. */
export async function readSpreadsheet(file: { name: string; arrayBuffer(): Promise<ArrayBuffer> }): Promise<Grid> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip || /\.xlsx$/i.test(file.name)) return parseXlsx(bytes);
  if (/\.xls$/i.test(file.name)) throw new Error("صيغة Excel القديمة (.xls) غير مدعومة؛ احفظ الملف بصيغة .xlsx أو CSV");
  return parseCsv(new TextDecoder().decode(bytes));
}
