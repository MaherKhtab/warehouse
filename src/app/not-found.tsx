import Link from "next/link";
import { Icon } from "@/components/shell/icons";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-night text-brand-300">
        <Icon name="box" className="size-7" />
      </span>
      <h1 className="text-2xl font-bold text-ink-900">الصفحة غير موجودة</h1>
      <p className="text-ink-600">ربما تغيّر الرابط أو كُتب بشكل خاطئ.</p>
      <Link href="/" className="rounded-xl bg-gold px-5 py-2.5 font-semibold text-night hover:bg-gold-soft">
        العودة للرئيسية
      </Link>
    </main>
  );
}
