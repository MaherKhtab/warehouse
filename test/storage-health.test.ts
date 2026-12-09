// تقييم سعة التخزين المحلي قبل امتلائها.
import { describe, expect, it } from "vitest";
import { assessStorage } from "../src/lib/offline/storage-health";

const MB = 1024 * 1024;

describe("assessStorage", () => {
  it("is ok with plenty of space", () => {
    expect(assessStorage({ usage: 10 * MB, quota: 1000 * MB }, true)).toMatchObject({ level: "ok", message: null });
  });

  it("warns at 80% usage", () => {
    const h = assessStorage({ usage: 850 * MB, quota: 1000 * MB }, true);
    expect(h.level).toBe("warning");
    expect(h.message).toContain("85%");
  });

  it("is critical at 95% usage or under 5 MB remaining", () => {
    expect(assessStorage({ usage: 960 * MB, quota: 1000 * MB }, true).level).toBe("critical");
    expect(assessStorage({ usage: 46 * MB, quota: 50 * MB }, true).level).toBe("critical"); // 92% لكن 4MB فقط
  });

  it("mentions non-persistent storage only when space is tight", () => {
    expect(assessStorage({ usage: 10 * MB, quota: 1000 * MB }, false).message).toBeNull();
    expect(assessStorage({ usage: 960 * MB, quota: 1000 * MB }, false).message).toContain("غير دائم");
  });

  it("handles browsers that do not expose an estimate", () => {
    expect(assessStorage(null, null)).toMatchObject({ level: "unknown", ratio: null, message: null });
    expect(assessStorage({}, false).message).toContain("تخزيناً دائماً");
    expect(assessStorage({ usage: 1, quota: 0 }, true).level).toBe("unknown");
  });
});
