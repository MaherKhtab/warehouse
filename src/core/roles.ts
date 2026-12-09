// أدوار العضوية — وحدة نقية بلا اعتماد على قاعدة البيانات (تُستخدم في الواجهة والخادم).
export const MEMBER_ROLES = ["owner", "manager", "staff"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const ROLE_LABELS: Readonly<Record<MemberRole, string>> = {
  owner: "مالك",
  manager: "مدير",
  staff: "موظف مخزن",
};

const RANK: Readonly<Record<MemberRole, number>> = { staff: 1, manager: 2, owner: 3 };

export function isMemberRole(v: unknown): v is MemberRole {
  return typeof v === "string" && (MEMBER_ROLES as readonly string[]).includes(v);
}

/** هل الدور يكفي للحد الأدنى المطلوب؟ (owner ⊃ manager ⊃ staff) */
export function hasRole(role: MemberRole, min: MemberRole): boolean {
  return RANK[role] >= RANK[min];
}
