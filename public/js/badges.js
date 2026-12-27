/* Vitwar — the small marks the shop can put on a message.
 *
 * These used to be system emoji. They are not art the shop controls: the phone
 * supplies the glyph, so a bell was a different drawing on every device and
 * none of them was Vitwar. These are line marks in the brand ink, drawn here,
 * identical everywhere, and stored in the message as a short token.
 */
const S = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const BADGES = {
  bell:    { ar: "تنبيه",   svg: S('<path d="M12 4.2a4.8 4.8 0 0 0-4.8 4.8v3.1L5.6 15h12.8l-1.6-2.9V9A4.8 4.8 0 0 0 12 4.2Z"/><path d="M10 18.2a2 2 0 0 0 4 0"/>') },
  party:   { ar: "احتفال",  svg: S('<path d="M6.4 18.2 10.6 7.6l6 5.9-10.2 4.7Z"/><path d="M15.4 5.2v2M19 8.4h-2M17.6 3.6l1.4 1.4"/>') },
  fire:    { ar: "نار",     svg: S('<path d="M12 20c2.9 0 5-1.9 5-4.4 0-3-3.1-4.4-3.1-6.9 0 0-3.9 2.4-3.9 5.9 0-1-.9-1.9-.9-2.9 0 2.9-2.1 3.9-2.1 6.9C7 18.1 9.1 20 12 20Z"/><path d="M12.4 16.8c1 0 1.7-.8 1.7-1.7 0-1.2-1.2-1.7-1.2-2.7 0 0-1.5 1-1.5 2.3 0 .3-.4.7-.4 1.1 0 .6.6 1 1.4 1Z"/>') },
  choco:   { ar: "شوكولاتة", svg: S('<rect x="4.8" y="6" width="14.4" height="12" rx="2"/><path d="M9.6 6v12M14.4 6v12M4.8 10.4h14.4M4.8 13.6h14.4"/>') },
  sparkle: { ar: "لمعة",    svg: S('<path d="M12 3.4l1.9 5.3 5.3 1.9-5.3 1.9L12 17.8l-1.9-5.3L4.8 10.6l5.3-1.9z"/><path d="M18.4 16.2l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/>') },
  waffle:  { ar: "وافل",    svg: S('<rect x="5" y="5" width="14" height="14" rx="3.4"/><path d="M5 9.7h14M5 14.3h14M9.7 5v14M14.3 5v14"/>') },
};

export function badgeSvg(token) {
  const b = BADGES[token];
  return b ? b.svg : "";
}
