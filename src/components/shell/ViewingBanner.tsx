// يظهر فوق كل صفحة ما دام مالك المنصة داخل متجر زبون: أين هو، وأنه لا يغيّر شيئاً، وطريق العودة.
import { closeStoreAction } from "@/server/actions/view-store";
import { btn } from "@/components/ui/styles";

export function ViewingBanner({ store }: { store: string }) {
  return (
    <div role="status" className="no-print sticky top-0 z-40 border-b border-amber-300/60 bg-amber-50">
      <form action={closeStoreAction} className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm text-amber-900 sm:px-6">
        <span className="min-w-0 flex-1"><b>تشاهد «{store}» كما يراه صاحبه.</b> للقراءة فقط: لا يُحفظ أي تغيير.</span>
        <button className={btn("secondary", "xs")}>ارجع إلى غرفة التحكم</button>
      </form>
    </div>
  );
}
