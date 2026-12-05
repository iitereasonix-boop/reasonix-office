// Arabic labels for the office workflow records, shared by every screen that shows them.

export const originalKinds: Record<string, string> = { POWER_OF_ATTORNEY: "وكالة", CONTRACT: "عقد", DEED: "سند ملكية", CHEQUE: "شيك", IDENTITY: "وثيقة شخصية", OTHER: "أخرى" };
export const originalStatuses: Record<string, string> = { IN_OFFICE: "في المكتب", CHECKED_OUT: "خارج المكتب", RETURNED: "سُلّم للموكل" };
export const originalActions: Record<string, string> = { RECEIVED: "استلام من الموكل", CHECKED_OUT: "إخراج من المكتب", CHECKED_IN: "إعادة للمكتب", MOVED: "نقل مكان الحفظ", RETURNED_TO_CLIENT: "تسليم للموكل" };
export const filingKinds: Record<string, string> = { MEMO: "مذكرة", REQUEST: "طلب", PLEADING: "لائحة", APPEAL: "طعن", OTHER: "أخرى" };
export const filingStatuses: Record<string, string> = { READY: "جاهزة لم تُقدَّم", FILED: "أودعت", RETURNED: "أعيدت من المحكمة", WITHDRAWN: "سُحبت" };
export const approvalKinds: Record<string, string> = { SETTLEMENT: "عرض تسوية", EXPENSE: "مصروف إضافي", OTHER: "قرار آخر" };
export const approvalStatuses: Record<string, string> = { PENDING: "بانتظار الموكل", APPROVED: "وافق", REJECTED: "رفض", CANCELLED: "سُحب" };
export const serviceMethods: Record<string, string> = { PROCESS_SERVER: "محضر المحكمة", REGISTERED_MAIL: "بريد مسجل", PUBLICATION: "نشر في صحيفة", ELECTRONIC: "تبليغ إلكتروني", IN_PERSON: "تسليم باليد", OTHER: "أخرى" };
export const serviceResults: Record<string, string> = { SERVED: "تبلّغ", PENDING: "بانتظار الشرحات", REFUSED: "رفض التبلّغ", NOT_FOUND: "لم يُعثر عليه", WRONG_ADDRESS: "العنوان غير صحيح", OTHER: "أخرى" };
export const serviceStates: Record<string, [string, string]> = { served: ["تبلّغ", "good"], waiting: ["بانتظار النتيجة", "info"], "follow-up": ["بحاجة متابعة", "bad"], "not-started": ["لم يبدأ التبليغ", "warn"] };
export const expiringKinds: Record<string, string> = { POWER_OF_ATTORNEY: "وكالة", AUTHORIZATION: "تفويض", IDENTITY: "هوية أو جواز", COMMERCIAL_REGISTER: "سجل تجاري", OTHER: "أخرى" };
export const assetStatuses: Record<string, string> = { VERIFYING: "التحقق من الملكية", VERIFIED: "تم التحقق", IN_TRANSFER: "قيد النقل", TRANSFERRED: "نُقل للورثة", CLOSED: "أُقفل" };
export const debtStatuses: Record<string, string> = { OPEN: "قائم", PAID: "مسدد", DISPUTED: "متنازع عليه" };
export const coverageStatuses: Record<string, string> = { PENDING: "بانتظار تأكيد الزميل", ACCEPTED: "أكّد الزميل الحضور", DECLINED: "اعتذر الزميل", CANCELLED: "أُلغي" };
export const handoverReasons: Record<string, string> = { LEAVE: "إجازة", DEPARTURE: "مغادرة الموظف", OTHER: "سبب آخر" };
export const reportStatuses: Record<string, string> = { DRAFT: "مسودة", APPROVED: "معتمد", SHARED: "شُورك مع الشركة" };
export const courtChangeKinds: Record<string, string> = { HEARING_DATE: "تغيّر موعد جلسة", NEW_HEARING: "موعد جلسة جديد", STATUS: "تحديث حالة" };
export const courtChangeStatuses: Record<string, string> = { PENDING: "بانتظار الاعتماد", APPLIED: "اعتُمد", DISMISSED: "أُهمل" };
export const assignmentStatuses: Record<string, string> = { SENT: "أُرسل التكليف", DONE: "أعاد النتيجة", CANCELLED: "أُلغي" };
export const scanKinds: Record<string, string> = { amount: "مبلغ أو رقم", date: "تاريخ", "clause-changed": "بند معدّل", "clause-missing": "بند غير موجود في الممسوحة", "clause-added": "بند إضافي في الممسوحة" };

export const toLocalInput = (value: string | Date) => new Date(new Date(value).getTime() + 3 * 3_600_000).toISOString().slice(0, 16);
export const todayInput = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Amman" });
