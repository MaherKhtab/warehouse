// موزّع الأقسام الثلاثة: الدور بينها، وثلاثة زبائن في ثلاثة أقسام معاً لا يُسقطون الخدمة.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nextTurn } from "../scripts/sections.mjs";

const at = (id: string, o: object = {}) => ({ id, open: 0, last: 0, upAt: 0, ...o });

describe("nextTurn", () => {
  const base = { max: 2, now: 100_000, hold: 20_000, quiet: 4_000 };
  it("يبدأ حين يوجد مكان", () => {
    expect(nextTurn({ ...base, active: [] })).toBe("go");
    expect(nextTurn({ ...base, active: [at("a")] })).toBe("go");
  });
  it("يُغلق الخامل الأقدم استعمالاً", () => {
    expect(nextTurn({ ...base, active: [at("a", { last: 50_000 }), at("b", { last: 10_000 })] })).toEqual({ evict: "b" });
  });
  it("لا يُغلق قسماً بدأ لتوّه وعليه زبائن", () => {
    const busy = { open: 1, last: 99_900, upAt: 95_000 };
    expect(nextTurn({ ...base, active: [at("a", busy), at("b", busy)] })).toBe("wait");
    expect(nextTurn({ ...base, active: [at("a", busy), at("b", { ...busy, upAt: 79_000 })] })).toEqual({ evict: "b" });
  });
  it("الذاكرة الضيقة تُخلي مكاناً قبل البدء ولو كان العدد يسمح", () => {
    expect(nextTurn({ ...base, active: [at("a")], used: 450, limit: 512 })).toEqual({ evict: "a" });
    expect(nextTurn({ ...base, active: [at("a")], used: 330, limit: 512 })).toBe("go");
    expect(nextTurn({ ...base, active: [], used: 450, limit: 512 })).toBe("go");
  });
});

describe.each([
  { name: "مكان لقسمين", max: "2", least: 3, most: 10 },
  { name: "مكان للثلاثة: يبدأ كل قسم مرة واحدة", max: "3", least: 3, most: 3 },
])("ثلاثة زبائن معاً — $name", ({ max, least, most }) => {
  const port = 20_000 + (process.pid % 20_000) + Number(max) * 10;
  let child: ChildProcess;
  let log = "";
  const get = (path: string, section: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      http
        .get({ host: "127.0.0.1", port, path, agent: false, headers: { cookie: `kairos_site=${section}` } }, (r) => {
          let body = "";
          r.on("data", (c) => (body += c)).on("end", () => resolve({ status: r.statusCode ?? 0, body }));
        })
        .on("error", reject);
    });

  beforeAll(async () => {
    const bin = join(mkdtempSync(join(tmpdir(), "sections-")), "fake-next.cjs");
    writeFileSync(
      bin,
      `const id=process.env.NEXT_PUBLIC_APP_EDITION;let first=1;console.log("START "+id);
setTimeout(()=>require("http").createServer((q,r)=>setTimeout(()=>r.end(id),first?(first=0,2500):20)).listen(+process.env.PORT,"127.0.0.1"),200);`,
    );
    child = spawn(process.execPath, ["scripts/sections.mjs", "start"], { env: { ...process.env, PORT: String(port), SECTION_BIN: bin, SECTION_MAX: max, SECTION_HOLD_MS: "800", SECTION_GAP_MS: "100" } });
    child.stdout?.on("data", (d) => (log += d));
    child.stderr?.on("data", (d) => (log += d));
    for (let i = 0; i < 100 && !log.includes("sections on"); i++) await new Promise((r) => setTimeout(r, 100));
  });
  afterAll(() => void child.kill());

  it("كل طلب يصل إلى قسمه، والأقسام تتناوب بهدوء", async () => {
    let served = 0;
    const visitor = async (id: string) => {
      for (let i = 0; i < 40; i++) {
        const r = await get("/login", id);
        expect(r).toEqual({ status: 200, body: id });
        served++;
      }
    };
    await Promise.all(["warehouse", "homeware", "accounting"].map(visitor));
    const starts = log.match(/START/g)?.length ?? 0;
    expect(served).toBe(120);
    expect(starts).toBeGreaterThanOrEqual(least);
    expect(starts).toBeLessThanOrEqual(most); // بلا دور: عشرات مرات البدء
    expect((await get("/api/health", "warehouse")).body).toBe("ok");
    expect(log).not.toContain("launcher:");
  }, 60_000);
});
