/* Vitwar — one table for every event the panels report.
 *
 * Each event carries its own emoji and both languages, so no call site writes a
 * bare string: the toast, the board, the sound cue and the push notification all
 * read from here, and an event added tomorrow cannot arrive without an emoji or
 * in only one language. The language follows the phone, the way the rest of the
 * panel does.
 */
export const EVENTS = {
  order_new:        { e: "🧾", ar: "أوردر جديد",              en: "New order" },
  order_accepted:   { e: "✅", ar: "قبلت الأوردر",            en: "Order accepted" },
  order_rejected:   { e: "⛔", ar: "رفضت الأوردر",            en: "Order rejected" },
  order_delete_try: { e: "⚠️", ar: "محاولة مسح أوردر",        en: "Order delete attempted" },
  order_deleted:    { e: "🗑️", ar: "اتمسح أوردر",             en: "Order deleted" },
  order_restored:   { e: "↩️", ar: "رجّعت الأوردر",           en: "Order restored" },
  order_failed:     { e: "❌", ar: "الأوردر فشل",              en: "Order failed" },
  order_preparing:  { e: "👨‍🍳", ar: "الأوردر بيتجهّز",        en: "Order preparing" },
  order_ready:      { e: "🔔", ar: "الأوردر جاهز",             en: "Order ready" },
  order_on_way:     { e: "🛵", ar: "الأوردر في الطريق",        en: "Order on the way" },
  order_delivered:  { e: "✅", ar: "الأوردر اتسلّم",            en: "Order delivered" },
  auto_accepted:    { e: "⚡", ar: "قبول تلقائي",              en: "Auto-accepted" },
  chat_message:     { e: "💬", ar: "رسالة من عميل",            en: "Customer message" },
  chat_closed:      { e: "🔒", ar: "قفلت المحادثة",            en: "Conversation closed" },
  chat_reopened:    { e: "🔓", ar: "فتحت المحادثة",            en: "Conversation reopened" },
  reaction:         { e: "🩷", ar: "تفاعل جديد",               en: "New reaction" },
  review_new:       { e: "⭐", ar: "تقييم جديد",               en: "New review" },
  save_ok:          { e: "✅", ar: "اتحفظ",                    en: "Saved" },
  error:            { e: "❌", ar: "حصلت مشكلة",               en: "Something went wrong" }
};

const LANG = () => ((navigator.language || "ar").toLowerCase().startsWith("en") ? "en" : "ar");

/* evText("order_new", "#1019 · 95 ج.م") -> { emoji, text, line } */
export function evText(key, extra, lang) {
  const ev = EVENTS[key] || EVENTS.error;
  const l = lang || LANG();
  const base = l === "en" ? ev.en : ev.ar;
  const tail = extra ? String(extra) : "";
  return {
    emoji: ev.e,
    text: tail ? `${base} · ${tail}` : base,
    line: tail ? `${ev.e} ${base} · ${tail}` : `${ev.e} ${base}`
  };
}
