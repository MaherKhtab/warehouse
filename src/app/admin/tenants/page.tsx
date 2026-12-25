// رابط قديم: اختيار الزبون صار من شريط غرفة التحكم.
import { redirect } from "next/navigation";

export default function OldTenantsPage() {
  redirect("/admin");
}
