// علامة الوقت خارج مجلد البيانات: تُقرأ كما كُتبت، ولا تُقبل معدّلة أو من جهاز آخر.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { readClockMark, writeClockMark } from "../src/server/desktop-clock";

const dir = mkdtempSync(join(tmpdir(), "kairos-clock-"));
const file = join(dir, "Kairos", "a.clock");
beforeAll(() => {
  process.env.DESKTOP_CLOCK_FILE = file;
  process.env.DESKTOP_DEVICE_ID = "a".repeat(64);
});
afterAll(() => {
  delete process.env.DESKTOP_CLOCK_FILE;
  delete process.env.DESKTOP_DEVICE_ID;
  rmSync(dir, { recursive: true, force: true });
});

it("keeps the latest seen time, and ignores an edited or foreign mark", () => {
  expect(readClockMark()).toBe(0);
  writeClockMark(1_800_000_000_000);
  expect(readClockMark()).toBe(1_800_000_000_000);
  const good = readFileSync(file, "utf8");
  writeFileSync(file, good.replace("1800000000000", "1700000000000"));
  expect(readClockMark()).toBe(0);
  writeFileSync(file, good);
  process.env.DESKTOP_DEVICE_ID = "b".repeat(64);
  expect(readClockMark()).toBe(0);
  delete process.env.DESKTOP_CLOCK_FILE;
  expect(readClockMark()).toBe(0);
});
