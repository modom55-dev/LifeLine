/** Estimated cost of one text part, including carrier fees (Twilio toll-free, Dec 2026). */
export const TEXT_PRICE = 0.0133;
/** Phone companies bill by parts: 160 plain characters, or 70 with an emoji or other special character. */
export function countSegments(text: string) {
  const plain = /^[\x20-\x5B\x5C-\x5F\x61-\x7E\n\r£¥èéùìòÇØøÅåÆæßÉÄÖÑÜ§¿äöñüà¡]*$/.test(text);
  const length = plain ? text.length + (text.match(/[\^{}\\[~\]|]/g)?.length ?? 0) : text.length;
  if (length === 0) return 0;
  const [one, many] = plain ? [160, 153] : [70, 67];
  return length <= one ? 1 : Math.ceil(length / many);
}
/** What people actually get. Carriers want the church's name and a way out on every text. */
export function fullText(body: string) {
  let text = body
    .trim()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...");
  // The name has to be in the words, not just in a link.
  if (!/wholelife/i.test(text.replace(/https?:\/\/\S+/g, ""))) text = `WholeLife: ${text}`;
  if (!/\bstop\b.*\bopt out\b/i.test(text)) text += " Reply STOP to opt out";
  return text;
}
