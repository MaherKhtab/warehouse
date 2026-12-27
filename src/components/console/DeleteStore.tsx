"use client";
// حذف متجر نهائياً: يعرض ما سيضيع، ولا يعمل زره حتى يُكتب اسم المتجر كما هو. الخادم يطابق الاسم ثانية.
import { useState } from "react";
import { deleteStoreAction } from "@/server/actions/platform";
import { FormStatus } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";
import { btn } from "@/components/ui/styles";

export function DeleteStore({ site, tenantId, name, lost }: { site: string; tenantId: string; name: string; lost: readonly { n: number; label: string }[] }) {
  const { state, pending, onSubmit } = useFormAction(deleteStoreAction);
  const [typed, setTyped] = useState("");
  const match = typed.trim() === name.trim();
  return (
    <section className="kx-panel" aria-labelledby="delete-store">
      <h2 id="delete-store">حذف «{name}» نهائياً</h2>
      <div className="in grid gap-4">
        <div className="kx-warn">
          <p>يُحذف المتجر وكل ما فيه، ولا يمكن التراجع أو الاسترجاع من السجل:</p>
          <p>{lost.map((x) => `${x.n.toLocaleString("en-US")} ${x.label}`).join(" · ")}</p>
        </div>
        <p className="kx-dim">حسابات الأعضاء (البريد وكلمة السر) تبقى، فقد تكون لمتاجر أخرى. إن أردت إيقافه مع حفظ بياناته، أوقف اشتراكه بدل الحذف.</p>
        <form onSubmit={onSubmit} className="grid gap-3">
          <input type="hidden" name="site" value={site} />
          <input type="hidden" name="tenantId" value={tenantId} />
          <label className="grid max-w-sm gap-1.5 text-sm">
            <span>اكتب اسم المتجر للتأكيد: <b>{name}</b></span>
            <input name="confirmName" className="kx-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" required />
          </label>
          <span>
            <button disabled={!match || pending} className={btn("danger", "sm")}>{pending ? "جارٍ الحذف…" : "احذف المتجر نهائياً"}</button>
          </span>
          <FormStatus state={state} pending={pending} />
        </form>
      </div>
    </section>
  );
}
