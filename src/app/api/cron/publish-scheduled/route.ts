import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { articleRevalidatePaths, revalidatePublicPaths } from "@/lib/revalidate";
import { writeAudit } from "@/lib/guard";
import { notifyArticlePublished } from "@/lib/notify-publish";
import { secretMatches } from "@/lib/secure-compare";

export const maxDuration = 60;

/**
 * مهمة Vercel Cron — النشر المجدول التلقائي
 * تعمل كل 5 دقائق: تقلب المقالات المجدولة التي حان موعدها إلى منشورة
 * وتعيد توليد صفحات المنصة العامة فورًا
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const authHeader = request.headers.get("authorization");
  const secret = authHeader?.replace("Bearer ", "") || url.searchParams.get("secret");

  /* مقارنة ثابتة الزمن — سد هجمات التوقيت على سر الـCron */
  if (!secretMatches(secret, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  try {
    const due = await prisma.article.findMany({
      where: {
        status: "SCHEDULED",
        scheduledAt: { lte: new Date() },
      },
      select: { id: true, slug: true, sectionId: true, shortCode: true },
    });

    for (const article of due) {
      await prisma.article.update({
        where: { id: article.id },
        data: {
          status: "PUBLISHED",
          publishedAt: new Date(),
          checklistPassed: true,
        },
      });

      /* إشعار القراء — النشر المجدول نفس حدث النشر اليدوي */
      const full = await prisma.article.findUnique({
        where: { id: article.id },
        select: { id: true, title: true, slug: true, summary: true },
      });
      if (full) await notifyArticlePublished(full);

      const section = article.sectionId
        ? await prisma.section.findUnique({
            where: { id: article.sectionId },
            select: { slug: true },
          })
        : null;

      await revalidatePublicPaths(
        articleRevalidatePaths({
          slug: article.slug,
          sectionSlug: section?.slug ?? null,
          shortCode: article.shortCode ?? null,
        }),
        article.slug,
      );
    }

    if (due.length > 0) {
      await writeAudit({
        action: "cron.published",
        meta: { count: due.length, slugs: due.map((d) => d.slug) },
      });
    }

    return NextResponse.json({ ok: true, published: due.length });
  } catch {
    return NextResponse.json({ error: "خطأ داخلي" }, { status: 500 });
  }
}
