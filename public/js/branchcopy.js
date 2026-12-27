/* How a branch says what it covers.
   One place decides the shape: the site's «بتطلب من» strip and the owner
   panel's preview both call this, so changing the wording is this function
   and nothing else. What the owner types per branch always wins over it. */
export function delivSentence(area) {
  const a = String(area || "").trim();
  if (!a) return "";
  return `بنوصل ${a} كلها - داخل نطاق ${a} فقط`;
}

/* The same sentence in English, for the site when it is reading in English.
   Kept next to the Arabic one so the two can never drift apart. */
export function delivSentenceEn(area) {
  const a = String(area || "").trim();
  if (!a) return "";
  return `We deliver inside ${a} - within ${a} only`;
}
