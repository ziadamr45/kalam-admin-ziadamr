/**
 * استدعاء إعادة التحقق الفوري في المنصة العامة لحظة النشر
 * On-Demand ISR: المنصة تعيد توليد صفحات المقال فورًا بدل انتظار 5 دقائق
 */

export async function revalidatePublicPaths(
  paths: string[],
  slug?: string,
  layout?: boolean,
  tags?: string[],
): Promise<void> {
  const publicUrl = process.env.PUBLIC_URL;
  const secret = process.env.REVALIDATE_SECRET;
  if (!publicUrl || !secret) return;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    await fetch(`${publicUrl}/api/revalidate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-revalidate-secret": secret,
      },
      /* layout: إعادة تحقق على مستوى التخطيط المشترك — تُحدّث القائمة
         الجانبية الحية (الأقسام) في كل صفحات المنصة فورًا
         tags: إبطال وسوم الكاش المسماة (مثل «sections» للتذييل الديناميكي) */
      body: JSON.stringify({ paths, slug, layout, tags }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
  } catch {
    // فشل إعادة التحقق غير حرج — ISR العادي (5 دقائق) سيغطي
  }
}

export function articleRevalidatePaths(opts: {
  slug: string;
  sectionSlug?: string | null;
  /** كود المسار القصير — يُبطل صفحة /a/<code> مع السلَج حتى يظهر التعديل فورًا على اللينك القصير */
  shortCode?: string | null;
}): string[] {
  const paths = ["/", `/article/${opts.slug}`];
  if (opts.shortCode) paths.push(`/a/${opts.shortCode}`);
  if (opts.sectionSlug) paths.push(`/section/${opts.sectionSlug}`);
  return paths;
}
