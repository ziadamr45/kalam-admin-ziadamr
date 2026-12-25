import { prisma } from "@/lib/prisma";
import { rankForScore } from "@/lib/ranks";
import { getImpactParams } from "@/lib/site-config";
import { dispatchNotification } from "@/lib/notifications/dispatcher";

export const ELDERS_THRESHOLD = 350;

export const IMPACT_POINTS = {
  READ_COMPLETE: 1,
  AI_DISCUSS: 1,
  COMMENT_APPROVED: 2,
  COMMENT_LIKED: 1,
  COMMENT_INSPIRING: 10,
  COMMENT_UNFEATURED: -10,
  QUOTE_SHARE: 1,
} as const;

export type ImpactActionType =
  | "READ_COMPLETE"
  | "AI_DISCUSS"
  | "COMMENT_APPROVED"
  | "COMMENT_LIKED"
  | "COMMENT_INSPIRING"
  | "COMMENT_UNFEATURED"
  | "QUOTE_SHARE"
  | "CHANNEL_UNLOCKED"
  | "CALIBRATION"
  | "ADMIN_ADJUST";

export type AwardResult = {
  awarded: boolean;
  reason?: "DUPLICATE" | "DAILY_LIMIT" | "INVALID";
  impactScore: number;
  rank: string;
  rankUp: boolean;
  points: number;
};

function startOfCairoDay(): Date {
  const now = new Date();
  const cairo = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  cairo.setUTCHours(0, 0, 0, 0);
  return new Date(cairo.getTime() - 3 * 60 * 60 * 1000);
}

async function celebrateEldersThreshold(userId: string): Promise<void> {
  try {
    await prisma.impactLog.create({
      data: {
        userId,
        actionType: "CHANNEL_UNLOCKED",
        points: 0,
        reason: "عبور عتبة «أهل الكلمة» — فُتحت قناة المقترحات الخاصة",
        dedupKey: `CH:${userId}`,
      },
    });

    try {
      const u = await prisma.user.findUnique({
        where: { id: userId },
        select: { isVerified: true, verificationType: true },
      });
      if (u && !u.isVerified) {
        await prisma.user.update({
          where: { id: userId },
          data: {
            isVerified: true,
            verifiedAt: new Date(),
            verificationType: "NOTABLE",
            verificationLabel: "عضو أهل الكلمة",
          },
        });
      }
    } catch {
      /* منح التوثيق زينة لا تعطل الاحتفال */
    }

    await dispatchNotification({
      userId,
      type: "AHL_AL_KALIMA_UNLOCKED",
      title: "مبارك! بلغت 350 نقطة أثر وفُتحت لك قناة أهل الكلمة رسميًا ✦",
      message:
        "بلغ رصيد أثرك عتبة الـ350 نقطة، ووُثّق حسابك رسميًا كعضو في «أهل الكلمة»، وفُتحت لك قناة المقترحات الخاصة — كلمتك لها وزن الآن.",
      link: "/profile",
      pushTag: "channel-unlocked",
      metadata: { threshold: 350, verificationType: "NOTABLE" },
      channels: "ALL",
    }).catch(() => {});

    await prisma.auditEvent
      .create({
        data: {
          type: "USER_VERIFIED",
          actorType: "SYSTEM",
          actorId: userId,
          message: "توثيق تلقائي: بلوغ عتبة «أهل الكلمة» — شارة عضو أهل الكلمة",
          meta: { verificationType: "NOTABLE", label: "عضو أهل الكلمة" } as never,
        },
      })
      .catch(() => {});
  } catch {
    /* ازدواج الاحتفال مستحيل بقيد فريد */
  }
}

export async function awardImpact(opts: {
  userId: string;
  actionType: ImpactActionType;
  points?: number;
  articleId?: string | null;
  dedupKey?: string | null;
  reason?: string | null;
  dailyCap?: number;
}): Promise<AwardResult> {
  const params = await getImpactParams().catch(() => null);
  const weightKey = opts.actionType as keyof typeof IMPACT_POINTS;
  const resolvedPoints =
    opts.points ?? (params && weightKey in IMPACT_POINTS ? Number(params[weightKey] ?? 0) : 0);
  const threshold = params?.ELDERS_THRESHOLD ?? ELDERS_THRESHOLD;
  const dailyCap = opts.dailyCap ?? (opts.actionType === "READ_COMPLETE" ? params?.READ_DAILY_CAP ?? 0 : 0);

  const before = await prisma.user.findUnique({
    where: { id: opts.userId },
    select: { impactScore: true, intellectualRank: true },
  });
  if (!before) {
    return { awarded: false, reason: "INVALID", impactScore: 0, rank: "قارئ متأمل", rankUp: false, points: 0 };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      if (dailyCap && dailyCap > 0) {
        const todayCount = await tx.impactLog.count({
          where: {
            userId: opts.userId,
            actionType: opts.actionType,
            createdAt: { gte: startOfCairoDay() },
          },
        });
        if (todayCount >= dailyCap) {
          return null;
        }
      }

      await tx.impactLog.create({
        data: {
          userId: opts.userId,
          actionType: opts.actionType,
          points: resolvedPoints,
          articleId: opts.articleId ?? null,
          dedupKey: opts.dedupKey ?? null,
          reason: opts.reason ?? null,
        },
      });

      const newScore = Math.max(0, before.impactScore + resolvedPoints);
      const newRank = rankForScore(newScore);

      await tx.user.update({
        where: { id: opts.userId },
        data: { impactScore: newScore, intellectualRank: newRank },
      });

      return {
        impactScore: newScore,
        rank: newRank,
        crossedThreshold:
          before.impactScore < threshold && newScore >= threshold,
      } as const;
    });

    if (result === null) {
      return {
        awarded: false,
        reason: "DAILY_LIMIT",
        impactScore: before.impactScore,
        rank: before.intellectualRank,
        rankUp: false,
        points: 0,
      };
    }

    if (result.crossedThreshold) void celebrateEldersThreshold(opts.userId);

    return {
      awarded: true,
      impactScore: result.impactScore,
      rank: result.rank,
      rankUp: result.rank !== before.intellectualRank,
      points: resolvedPoints,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("Unique constraint") || msg.includes("P2002")) {
      return {
        awarded: false,
        reason: "DUPLICATE",
        impactScore: before.impactScore,
        rank: before.intellectualRank,
        rankUp: false,
        points: 0,
      };
    }
    throw err;
  }
}

export type FeatureResult =
  | { ok: true; featured: boolean; points: number; impactScore: number; rank: string }
  | { ok: false; error: string; status: number };

export async function setCommentFeatured(opts: {
  commentId: string;
  featured: boolean;
  reason: string;
}): Promise<FeatureResult> {
  const comment = await prisma.comment.findUnique({
    where: { id: opts.commentId },
    select: {
      id: true,
      userId: true,
      isInspiring: true,
      user: { select: { id: true, banned: true } },
      article: { select: { id: true, slug: true, title: true } },
    },
  });
  if (!comment) return { ok: false, error: "التعليق غير موجود", status: 404 };
  if (opts.featured && (!comment.userId || comment.user?.banned)) {
    return { ok: false, error: "التمييز للتعليقات المسجلة بحساب نشط فقط", status: 400 };
  }

  const params = await getImpactParams().catch(() => null);
  const inspiringPoints = params?.COMMENT_INSPIRING ?? IMPACT_POINTS.COMMENT_INSPIRING;
  const unfeaturedPoints = params?.COMMENT_UNFEATURED ?? IMPACT_POINTS.COMMENT_UNFEATURED;
  const points = opts.featured ? inspiringPoints : unfeaturedPoints;

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const flipped = await tx.comment.updateMany({
        where: { id: comment.id, isInspiring: !opts.featured },
        data: { isInspiring: opts.featured },
      });
      if (flipped.count === 0) {
        return {
          conflict: true as const,
        };
      }

      const user = await tx.user.findUnique({
        where: { id: comment.userId! },
        select: { impactScore: true, intellectualRank: true },
      });
      const newScore = Math.max(0, (user?.impactScore ?? 0) + points);
      const newRank = rankForScore(newScore);

      await tx.impactLog.create({
        data: {
          userId: comment.userId!,
          actionType: opts.featured ? "COMMENT_INSPIRING" : "COMMENT_UNFEATURED",
          points,
          articleId: comment.article.id,
          reason: `سبب ${opts.featured ? "التمييز" : "إلغاء التمييز"} (إداري): ${opts.reason}`,
        },
      });

      await tx.user.update({
        where: { id: comment.userId! },
        data: { impactScore: newScore, intellectualRank: newRank },
      });

      return { conflict: false as const, impactScore: newScore, rank: newRank };
    });

    if (outcome.conflict) {
      return {
        ok: false,
        error: opts.featured
          ? "التعليق مُعلَّم أصلًا"
          : "التعليق غير مُعلَّم أصلًا — لا خصم",
        status: 409,
      };
    }

    if (comment.userId) {
      void dispatchNotification({
        userId: comment.userId,
        type: opts.featured ? "COMMENT_FEATURED" : "COMMENT_UNFEATURED",
        title: opts.featured ? "تم تمييز تعليقك كتعليق ملهم ✦" : "أُلغي تمييز تعليقك",
        message: opts.featured
          ? `تم تمييز تعليقك بمقال «${comment.article.title}» (+${inspiringPoints} نقاط). السبب: ${opts.reason}`
          : `تم إلغاء تمييز تعليقك بمقال «${comment.article.title}» (${unfeaturedPoints} نقاط). السبب: ${opts.reason}`,
        link: `/article/${comment.article.slug}#comment-${comment.id}`,
        pushTag: opts.featured ? "inspiring-comment" : "uninspiring-comment",
        metadata: { reason: opts.reason, pointsDelta: points, articleId: comment.article.id },
        channels: opts.featured ? "IN_APP_AND_PUSH" : "IN_APP",
      }).catch(() => {});
    }

    return {
      ok: true,
      featured: opts.featured,
      points,
      impactScore: outcome.impactScore,
      rank: outcome.rank,
    };
  } catch {
    return { ok: false, error: "تعذّرت المعاملة — أعد المحاولة", status: 500 };
  }
}

export function requiredReadSeconds(content: string): number {
  const words = content.replace(/\[\[[^\]]+\]\]/g, " ").split(/\s+/).filter(Boolean).length;
  return Math.round(Math.min(240, Math.max(20, words / 3.1)));
}
