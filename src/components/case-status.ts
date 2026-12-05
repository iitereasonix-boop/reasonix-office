export const statusTone = (status: string) =>
  ({ IN_PROGRESS: "good", OPEN: "info", ON_HOLD: "warn", CLOSED: "neutral" })[status] ?? "neutral";

export const typeColor = (type: string) =>
  `var(--cat-${["CIVIL", "COMMERCIAL", "CRIMINAL", "PERSONAL_STATUS", "ADMINISTRATIVE"].indexOf(type) + 1})`;

const actionLabels: Record<string, string> = {
  EMAIL_SENT: "أرسل رسالة بريد إلكتروني",
  EMAIL_FAILED: "تعذر إرسال رسالة بريد",
  CASE_CREATED: "فُتحت القضية", CASE_UPDATED: "عُدّلت بيانات القضية", CASE_DELETED: "حُذفت القضية", CASE_UPDATE_ADDED: "أضيف تحديث",
  HEARING_CREATED: "سُجلت جلسة", HEARING_UPDATED: "عُدّلت جلسة", HEARING_DELETED: "حُذفت جلسة",
  JUDGMENT_CREATED: "سُجل حكم", JUDGMENT_UPDATED: "عُدّل حكم", JUDGMENT_DELETED: "حُذف حكم", JUDGMENT_CONFIRMDEADLINE: "أُكد موعد الطعن", JUDGMENT_DISMISSDEADLINE: "أُلغي اقتراح موعد الطعن",
  DOCUMENT_UPLOADED: "رُفع مستند", DOCUMENT_UPDATED: "عُدّل مستند", DOCUMENT_DELETED: "حُذف مستند", DOCUMENT_VIEWED: "فُتح مستند", DOCUMENT_DOWNLOADED: "نُزّل مستند",
  MESSAGE_DRAFT_CREATED: "أنشئت مسودة رسالة", MESSAGE_APPROVE: "اعتُمدت رسالة", MESSAGE_MARKSENT: "سُجل إرسال رسالة", MESSAGE_SENT_API: "أُرسلت رسالة عبر واتساب", MESSAGE_CANCEL: "أُلغيت رسالة", MESSAGE_EDITED: "عُدّلت رسالة", MESSAGE_RECEIVED: "وردت رسالة",
  AI_QUESTION: "سؤال للمساعد", AI_DRAFT_CREATED: "جهّز المساعد مسودة", AI_MESSAGE_DRAFT_CREATED: "جهّز المساعد رسالة",
  DRAFT_APPROVE: "اعتُمدت مسودة", DRAFT_REJECT: "رُفضت مسودة", DRAFT_REOPEN: "أعيد فتح مسودة", DRAFT_FROM_TEMPLATE: "أنشئت مسودة من قالب",
  INVOICE_CREATED: "أنشئت فاتورة", INVOICE_DELETED: "حُذفت فاتورة", PAYMENT_RECORDED: "سُجلت دفعة", INTAKE_ACCEPTED: "فُتحت من ملف التوزيع",
  TASK_CREATED: "أضيفت مهمة", TASK_UPDATED: "عُدّلت مهمة", TASK_DELETED: "حُذفت مهمة", NATIONAL_ID_VIEWED: "عُرض الرقم الوطني", RECORD_RESTORED: "استُرجع سجل",
  SETTINGS_UPDATED: "عُدّلت الإعدادات", TEMPLATE_UPDATED: "عُدّل قالب", DEADLINE_RULE_CREATED: "أضيفت قاعدة موعد", DEADLINE_RULE_DELETED: "حُذفت قاعدة موعد",
  PASSWORD_CHANGED: "غُيّرت كلمة المرور", STAFF_CREATED: "أضيف موظف", STAFF_ACTIVATED: "فُعّل موظف", STAFF_DEACTIVATED: "عُطّل موظف", STAFF_PASSWORD_RESET: "أعيد تعيين كلمة مرور موظف",
  HEARING_COVERAGE_REQUESTED: "طُلب زميل لتغطية جلسة", HEARING_COVERAGE_ACCEPTED: "قبل زميل تغطية جلسة", HEARING_COVERAGE_DECLINED: "اعتذر زميل عن تغطية جلسة", HEARING_COVERAGE_CANCELLED: "أُلغي طلب تغطية جلسة",
  HANDOVER_ITEM: "سُلّم الملف لموظف آخر", HANDOVER_ACKNOWLEDGED: "أكّد الموظف استلام الملف",
  ORIGINAL_RECEIVED: "استُلم أصل", ORIGINAL_CHECKED_OUT: "أُخرج أصل من المكتب", ORIGINAL_CHECKED_IN: "أُعيد أصل للمكتب", ORIGINAL_MOVED: "نُقل أصل", ORIGINAL_RETURNED_TO_CLIENT: "سُلّم أصل للموكل", ORIGINAL_DELETED: "حُذف أصل",
  FILING_CREATED: "أضيف إيداع", FILING_FILED: "سُجل إيداع لدى المحكمة", FILING_UPDATED: "عُدّل إيداع", FILING_DELETED: "حُذف إيداع",
  APPROVAL_REQUESTED: "أُرسل طلب موافقة للموكل", APPROVAL_APPROVED: "وافق الموكل", APPROVAL_REJECTED: "رفض الموكل", APPROVAL_CANCELLED: "سُحب طلب موافقة",
  CLOSING_UPDATED: "حُدّثت قائمة الإغلاق", CASE_ARCHIVED: "أُرشفت القضية", FINAL_COPY_EXPORTED: "جُهّزت النسخة النهائية للموكل",
  SERVICE_PARTY_ADDED: "أضيف طرف للتبليغ", SERVICE_ATTEMPT: "سُجلت محاولة تبليغ", SERVICE_PARTY_REMOVED: "حُذف طرف من التبليغ",
  DOCUMENT_REDACTED: "أنشئت نسخة محجوبة", DOCUMENTS_COMPARED: "قورنت نسخة ممسوحة بالأصل", PRE_FILING_CHECK: "فُحصت لائحة قبل التقديم", DOCUMENT_OCR_TEXT_CORRECTED: "صُحّح نص مستند",
  COURT_NOTICE_READ: "قُرئ إشعار محكمة", COURT_CHANGE_APPLIED: "اعتُمد تحديث من المحكمة", COURT_CHANGE_DISMISSED: "أُهمل تحديث من المحكمة",
  CLAIM_CREATED: "فُتحت مطالبة مالية", CLAIM_ENTRY_ADDED: "أضيف قيد للمطالبة", CLAIM_ENTRY_DELETED: "حُذف قيد من المطالبة", CLAIM_STATEMENT_APPROVED: "اعتُمد كشف احتساب",
  EXPIRY_TRACKED: "أضيفت وثيقة لمتابعة الانتهاء", EXPIRY_RENEWED: "جُددت وثيقة",
  CORRESPONDENT_ASSIGNED: "كُلّف محامٍ مراسل", CORRESPONDENT_REPORTED: "أرسل المحامي المراسل النتيجة", CORRESPONDENT_DOWNLOADED: "نزّل المحامي المراسل مستنداً", CORRESPONDENT_CANCELLED: "أُلغي تكليف مراسل", CORRESPONDENT_EXPENSE_RECORDED: "سُجلت مصاريف المراسل",
  ESTATE_HEIR_ADDED: "أضيف وارث", ESTATE_ASSET_ADDED: "أضيف أصل للتركة", ESTATE_DEBT_ADDED: "أضيف دين على التركة", ESTATE_HEIR_UPDATED: "عُدّل وارث", ESTATE_ASSET_UPDATED: "عُدّل أصل للتركة", ESTATE_DEBT_UPDATED: "عُدّل دين",
  BULK_ACTION: "إجراء جماعي من مجموعة الملفات",
  EXPENSE_CREATED: "سُجل مصروف", EXPENSE_DELETED: "حُذف مصروف", TIME_LOGGED: "سُجلت ساعات عمل", TIME_DELETED: "حُذفت ساعات عمل", INVOICE_SCHEDULED: "جُدولت دفعات فاتورة",
};
export const actionLabel = (action: string) => actionLabels[action] ?? action;
