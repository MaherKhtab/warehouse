// عدّاد زيارات صفحات القوالب: لا يلمس قاعدة البيانات (src/server/gallery-visits.ts يكتبها دفعة لاحقاً).
import { acceptVisit, visits } from "@/server/gallery-visits";

export const POST = (request: Request): Promise<Response> => acceptVisit(request, visits());
