// bwip-js ينشر أنواعه تحت شرط "node" فقط في exports، وهو شرط لا يستخدمه TypeScript مع
// moduleResolution: "bundler". بدل تغيير حلّ كل الحزم (customConditions)، نصرّح هنا بالواجهة
// الوحيدة المستخدمة (toSVG) بأنواع صارمة. التشغيل الفعلي يحلّ نسخة Node من الحزمة كالمعتاد.
declare module "bwip-js" {
  export interface RenderOptions {
    bcid: string;
    text: string;
    scale?: number;
    height?: number;
    includetext?: boolean;
    eclevel?: "L" | "M" | "Q" | "H";
    padding?: number;
  }
  export function toSVG(opts: RenderOptions): string;
}
