/**
 * مولّد الرمز القصير للمقالات — المسار /a/<code>
 * سلَج المقال عربي، فيُرمَّز في تليجرام وغيره إلى %D9%87…؛ هذا الرمز ASCII
 * قصير مشتق من العنوان، ومقروء للعين العربية (نقل حرفي مبسّط بلا حركات)،
 * وفريد على مستوى الجدول عبر الفهرس الفريد على العمود shortCode.
 */

import { prisma } from "@/lib/prisma";

const LETTERS: Record<string, string> = {
  "ا": "a", "أ": "a", "إ": "a", "آ": "a", "ب": "b", "ت": "t", "ث": "th",
  "ج": "j", "ح": "h", "خ": "kh", "د": "d", "ذ": "dh", "ر": "r", "ز": "z",
  "س": "s", "ش": "sh", "ص": "s", "ض": "d", "ط": "t", "ظ": "z", "ع": "a",
  "غ": "gh", "ف": "f", "ق": "q", "ك": "k", "ل": "l", "م": "m", "ن": "n",
  "ه": "h", "و": "u", "ي": "i", "ى": "a", "ة": "a", "ء": "", "ؤ": "u",
  "ئ": "i",
};

/** كلمات وظيفية لا تُبنى عليها هوية الرابط (عربية وإنجليزية) */
const STOPWORDS = new Set([
  "في", "من", "على", "الى", "إلى", "عن", "مع", "هو", "هي", "هم", "ان", "أن",
  "إن", "انه", "أنه", "لا", "ما", "هل", "ثم", "او", "أو", "قد", "كل", "بعض",
  "غير", "سوى", "بين", "عند", "عندما", "حين", "حيث", "هذا", "هذه", "ذلك",
  "التي", "الذي", "الذين", "كان", "كانت", "يكون", "نحن", "انا", "أنا",
  "the", "of", "and", "a", "an", "to", "in", "on", "for", "is", "it", "that",
  "this", "with", "why", "how", "what",
]);

const MAX_LENGTH = 20;

/** نقل حرفي عربي → لاتيني (بلا حركات) ثم تنظيف */
export function transliterateArabic(input: string): string {
  const cleaned = (input ?? "")
    .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g, "")
    .toLowerCase();
  let out = "";
  for (const ch of cleaned) {
    const mapped = LETTERS[ch];
    if (mapped !== undefined) out += mapped;
    else if (/[a-z0-9]/.test(ch)) out += ch;
    else out += " ";
  }
  return out;
}

/** كود ASCII قصير من العنوان — أول كلمتين معتبرتين بلا أداة تعريف */
export function deriveShortCode(title: string): string {
  const words = (title ?? "")
    .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .filter((word) => !STOPWORDS.has(word.toLowerCase()));

  const picked: string[] = [];
  let length = 0;
  for (const word of words) {
    const part = transliterateArabic(word)
      .replace(/[^a-z0-9]/g, "")
      .replace(/^al(?=[b-z])/, "")
      .slice(0, 14);
    if (part.length < 2) continue;
    if (picked.length && length + part.length + 1 > MAX_LENGTH) break;
    picked.push(part);
    length += part.length + 1;
    if (picked.length === 2) break;
  }

  const code = picked.join("-").replace(/^-+|-+$/g, "").slice(0, MAX_LENGTH);
  return code.length >= 2 ? code : "maqal";
}

/** كود فريد فعليًا على مستوى الجدول — يضيف رقمًا عند التعارض */
export async function uniqueShortCode(title: string): Promise<string> {
  const base = deriveShortCode(title);
  for (let n = 1; n <= 60; n += 1) {
    const candidate = n === 1 ? base : `${base.slice(0, MAX_LENGTH - 3)}-${n}`;
    const clash = await prisma.article.findUnique({
      where: { shortCode: candidate },
      select: { id: true },
    });
    if (!clash) return candidate;
  }
  return `${base.slice(0, 10)}-${Date.now().toString(36)}`;
}
