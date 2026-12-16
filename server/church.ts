import { createHash, randomBytes } from "node:crypto";
import { parse } from "cookie";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { bulletinSchema, CHURCH_SLUG, type ChurchInfo } from "@shared/bulletin";
import { churches, churchBulletins, connectionCards, pilotInvites } from "../drizzle/schema";
import {
  CARD_INTERESTS,
  cardInput,
  listCards,
  notAvailable,
  recordCard,
  unreadCount,
} from "./connect";
import { churchTextNumber, mainNumber, messagingConfig, setChurchTextNumber, setPrayerLineNewMenu, setTextsApproved } from "./messaging";
import { personInput, setDeskPerson } from "./phoneMenu";
import {
  AD_CATEGORIES,
  AD_DAYS,
  AD_RULES,
  AD_DISCLAIMER,
  MAX_PHOTOS,
  photoWithAd,
  withPhotos,
  adInput,
  approveAd,
  CATEGORY_LABELS,
  listAllAds,
  listLiveAds,
  pendingAdCount,
  recordAd,
  removeAd,
  reportAd,
  reportInput,
  clearAdReport,
  REPORT_REASONS,
  TITHE_PERCENT,
  WANT_ADS_LABEL,
} from "./wantAds";
import { loadWeekFromSheet, SheetImportError, teamSheetId } from "./sheetImport";
import {
  addPrayer,
  approvePrayer,
  listForLeaders,
  listWall,
  prayerInput,
  recordPrayer,
  removePrayer,
  waitingCount,
} from "./prayerWall";
import { cancelInput, cancelSignup, removeSignup, saveSignup, signupInput, signupsByEvent } from "./eventSignups";
import * as chat from "./groupChat";
import * as serving from "./serving";
import * as texts from "./churchTexts";
import * as front from "./frontPage";
import { clipsInput } from "../shared/clips";
import * as voice from "./voicePrayer";
import { addLeader, isLeader, leaderInput, listLeaders, removeLeader } from "./leaders";
import { listPrayerMessages, PRAYER_LINE_NUMBER, streamRecording } from "./prayerLine";
import { prayerMessages, staffMembers } from "../drizzle/schema";
import {
  DEFAULT_RADIUS_METERS,
  ROLE_LABELS,
  STAFF_COOKIE,
  STAFF_COOKIE_MS,
  deviceToken,
  getSite,
  hashPin,
  lastPunch,
  listStaff,
  newPin,
  pinInput,
  punchInput,
  recentCheckins,
  recordPunch,
  saveSite,
  siteInput,
  staffFromPin,
  staffFromToken,
  staffInput,
} from "./checkin";
import type { Response } from "express";
import {
  alertInput,
  deviceCounts,
  pushConfig,
  recentAlerts,
  registerInput,
  saveDevice,
  sendAlert,
} from "./push";
import { getDb } from "./db";
import type { TrpcContext } from "./_core/context";
import { ENV } from "./_core/env";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";

export const PILOT_COOKIE = "cc_pilot_access";
export const PILOT_SESSION_MS = 7 * 24 * 60 * 60 * 1000;
export const hashPilotSecret = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const opaqueSecret = /^[a-f0-9]{64}$/;
const pilotBulletinSchema = bulletinSchema.refine(
  bulletin => bulletin.sampleData,
  {
    message: "The restricted pilot must remain labeled sample data.",
    path: ["sampleData"],
  }
);
const revisionSchema = z.number().int().min(1).max(2147483646);
const inviteCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
};
const invalidInvite = () =>
  new TRPCError({
    code: "FORBIDDEN",
    message: "Invalid or expired tester invitation.",
  });
const invalidActivation = () =>
  new TRPCError({
    code: "FORBIDDEN",
    message: "Invalid or expired activation key.",
  });

type ChurchRow = typeof churches.$inferSelect;
type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Executor = Pick<Database, "select" | "update" | "insert">;

async function database() {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Pilot storage is unavailable.",
    });
  return db;
}
function churchInfo(church: ChurchRow): ChurchInfo {
  return {
    id: church.id,
    slug: church.slug,
    name: church.name,
    location: church.location,
    serviceTime: church.serviceTime,
  };
}
async function pilotChurch(db?: Executor) {
  db ??= await database();
  const [church] = await db
    .select()
    .from(churches)
    .where(eq(churches.slug, CHURCH_SLUG))
    .limit(1);
  if (!church)
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "The restricted pilot has not been set up.",
    });
  return church;
}
const isLaunched = (church: ChurchRow) => Boolean(church.launchedAt);
/** Before launch only sample content is allowed; after launch real content is too. */
function assertContentAllowed(church: ChurchRow, bulletin: { sampleData: boolean }) {
  if (!isLaunched(church) && !bulletin.sampleData)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Open LifeLine to the congregation before saving real church content.",
    });
}
async function hasMemberAccess(ctx: TrpcContext, church: ChurchRow) {
  return (
    isLaunched(church) ||
    isOwner(ctx, church) ||
    Boolean(await validatedInvite(church.id, tokenFromCookie(ctx)))
  );
}
function isOwner(ctx: TrpcContext, church: ChurchRow) {
  return Boolean(
    ctx.user &&
      ctx.user.id > 0 &&
      !ctx.user.openId.startsWith("cron_") &&
      church.ownerOpenId &&
      ctx.user.openId === church.ownerOpenId
  );
}
/** True only for the deliberately configured owner address, verified by Google. */
function matchesConfiguredOwner(ctx: TrpcContext) {
  const configured = ENV.ownerEmail;
  const email = ctx.user?.email?.toLowerCase() ?? "";
  return Boolean(
    configured &&
      email &&
      email === configured &&
      ctx.user &&
      ctx.user.id > 0 &&
      ctx.user.loginMethod === "google"
  );
}
function requireMutationHeader(ctx: TrpcContext) {
  if (ctx.req.headers["x-churchconnect"] !== "1") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Required application request header is missing.",
    });
  }
}

// Bounded process-local abuse protection; never trust arbitrary forwarded IP headers.
const rateBuckets = new Map<string, { attempts: number; expires: number }>();
const RATE_WINDOW = 15 * 60 * 1000;
const MAX_BUCKETS = 1000;
function limitAttempt(ctx: TrpcContext, operation: "claim" | "redeem" | "card" | "ad" | "push" | "checkin" | "punch" | "wall" | "pray" | "signup" | "chat") {
  const now = Date.now();
  for (const [key, value] of rateBuckets)
    if (value.expires <= now) rateBuckets.delete(key);
  // req.ip honours exactly one trusted hosting-proxy hop (see index.ts).
  const address = ctx.req.ip ?? ctx.req.socket?.remoteAddress ?? "unknown";
  const key = `${operation}:${address}`;
  let bucket = rateBuckets.get(key);
  if (!bucket) {
    if (rateBuckets.size >= MAX_BUCKETS)
      rateBuckets.delete(rateBuckets.keys().next().value!);
    bucket = { attempts: 0, expires: now + RATE_WINDOW };
    rateBuckets.set(key, bucket);
  }
  bucket.attempts += 1;
  // On Sunday the whole church shares one Wi-Fi address, so member actions need generous limits.
  const limit = operation === "chat" ? 1500 : operation === "signup" ? 200 : operation === "pray" ? 600 : operation === "wall" ? 40 : operation === "claim" ? 10 : operation === "card" ? 60 : operation === "ad" ? 5 : operation === "push" ? 30 : operation === "checkin" ? 30 : operation === "punch" ? 200 : 20;
  if (bucket.attempts > limit) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Too many attempts. Try again later.",
    });
  }
}

export const mutationProcedure = publicProcedure.use(({ ctx, next }) => {
  requireMutationHeader(ctx);
  return next();
});
const authenticatedMutation = protectedProcedure.use(({ ctx, next }) => {
  requireMutationHeader(ctx);
  if (ctx.user.id <= 0 || ctx.user.openId.startsWith("cron_"))
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "A real Google sign-in is required.",
    });
  return next();
});
const ownerProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const church = await pilotChurch();
  if (!isOwner(ctx, church))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only the church owner may access this workspace.",
    });
  return next({ ctx: { ...ctx, church } });
});
const ownerMutation = ownerProcedure.use(({ ctx, next }) => {
  requireMutationHeader(ctx);
  return next();
});

function tokenFromCookie(ctx: TrpcContext): string | null {
  try {
    const token = parse(ctx.req.headers.cookie ?? "")[PILOT_COOKIE];
    return token && opaqueSecret.test(token) ? token : null;
  } catch {
    return null;
  }
}
async function validatedInvite(churchId: number, token: string | null) {
  if (!token || !opaqueSecret.test(token)) return null;
  const db = await database();
  const [invite] = await db
    .select()
    .from(pilotInvites)
    .where(
      and(
        eq(pilotInvites.churchId, churchId),
        eq(pilotInvites.tokenHash, hashPilotSecret(token)),
        isNull(pilotInvites.revokedAt),
        gt(pilotInvites.expiresAt, new Date())
      )
    )
    .limit(1);
  return invite ?? null;
}
async function workspace(db: Executor, church: ChurchRow) {
  const [record] = await db
    .select()
    .from(churchBulletins)
    .where(eq(churchBulletins.churchId, church.id))
    .limit(1);
  if (!record)
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "The bulletin has not been set up.",
    });
  return {
    church: churchInfo(church),
    draft: record.draft,
    published: record.published,
    revision: record.revision,
    savedAt: record.savedAt,
    publishedAt: record.publishedAt,
  };
}
export async function saveDraft(
  db: Database,
  church: ChurchRow,
  bulletin: z.infer<typeof bulletinSchema>,
  revision: number
) {
  return db.transaction(async tx => {
    const [result] = await tx
      .update(churchBulletins)
      .set({ draft: bulletin, revision: revision + 1, savedAt: new Date() })
      .where(
        and(
          eq(churchBulletins.churchId, church.id),
          eq(churchBulletins.revision, revision)
        )
      );
    if (result.affectedRows !== 1) throw conflict();
    return workspace(tx, church);
  });
}
function conflict() {
  return new TRPCError({
    code: "CONFLICT",
    message:
      "This bulletin changed in another session. Reload the latest saved version before trying again.",
  });
}

export const pilotRouter = router({
  status: publicProcedure.query(async ({ ctx }) => {
    const church = await pilotChurch();
    const owner = isOwner(ctx, church);
    const access = await hasMemberAccess(ctx, church);
    return {
      isOwner: owner,
      isLeader: owner || (await canSendAlerts(ctx, church)),
      authenticated: Boolean(
        ctx.user && ctx.user.id > 0 && !ctx.user.openId.startsWith("cron_")
      ),
      hasMemberAccess: access,
      ownerClaimed: Boolean(church.ownerOpenId),
      canActivateByEmail: !church.ownerOpenId && matchesConfiguredOwner(ctx),
      userEmail: ctx.user?.email ?? null,
      userName: ctx.user?.name ?? null,
      church: churchInfo(church),
      launched: isLaunched(church),
      pilotRestricted: !isLaunched(church),
    };
  }),
  claimOwner: authenticatedMutation
    .use(({ ctx, next }) => {
      limitAttempt(ctx, "claim");
      return next();
    })
    .input(
      z.object({
        key: z.string().max(256, "Invalid or expired activation key.").optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      const church = await pilotChurch(db);
      const now = new Date();
      if (!input.key) {
        // Configured-owner path: the maintainer set OWNER_EMAIL, and Google
        // verified this account holds it. Still only succeeds while unclaimed.
        if (!matchesConfiguredOwner(ctx)) throw invalidActivation();
        const [result] = await db
          .update(churches)
          .set({
            ownerOpenId: ctx.user.openId,
            ownerClaimedAt: now,
            activationKeyHash: null,
            activationExpiresAt: null,
          })
          .where(and(eq(churches.id, church.id), isNull(churches.ownerOpenId)));
        if (result.affectedRows !== 1) throw invalidActivation();
        return { success: true as const };
      }
      if (!opaqueSecret.test(input.key)) throw invalidActivation();
      // Single conditional UPDATE consumes the key and establishes ownership atomically.
      const [result] = await db
        .update(churches)
        .set({
          ownerOpenId: ctx.user.openId,
          ownerClaimedAt: now,
          activationKeyHash: null,
          activationExpiresAt: null,
        })
        .where(
          and(
            eq(churches.id, church.id),
            isNull(churches.ownerOpenId),
            eq(churches.activationKeyHash, hashPilotSecret(input.key)),
            gt(churches.activationExpiresAt, now)
          )
        );
      if (result.affectedRows !== 1) throw invalidActivation();
      return { success: true as const };
    }),
  redeem: mutationProcedure
    .use(({ ctx, next }) => {
      limitAttempt(ctx, "redeem");
      return next();
    })
    .input(
      z.object({
        token: z.string().max(256, "Invalid or expired tester invitation."),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const church = await pilotChurch();
      const invite = await validatedInvite(church.id, input.token);
      if (!invite) throw invalidInvite();
      ctx.res.cookie(PILOT_COOKIE, input.token, {
        ...inviteCookieOptions,
        maxAge: Math.min(
          PILOT_SESSION_MS,
          invite.expiresAt.getTime() - Date.now()
        ),
      });
      return { success: true as const };
    }),
  leave: mutationProcedure.mutation(({ ctx }) => {
    ctx.res.clearCookie(PILOT_COOKIE, inviteCookieOptions);
    return { success: true as const };
  }),
  invites: ownerProcedure.query(async ({ ctx }) => {
    const db = await database();
    // Explicit projection: neither hashes nor bearer tokens leave this endpoint.
    const rows = await db
      .select({
        id: pilotInvites.id,
        label: pilotInvites.label,
        expiresAt: pilotInvites.expiresAt,
        revokedAt: pilotInvites.revokedAt,
        createdAt: pilotInvites.createdAt,
      })
      .from(pilotInvites)
      .where(eq(pilotInvites.churchId, ctx.church.id))
      .orderBy(desc(pilotInvites.createdAt));
    return rows.map(({ revokedAt, ...row }) => ({
      ...row,
      revoked: Boolean(revokedAt),
    }));
  }),
  createInvite: ownerMutation
    .input(z.object({ label: z.string().trim().min(1).max(120) }))
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      const token = randomBytes(32).toString("hex");
      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime() + PILOT_SESSION_MS);
      const [result] = await db.insert(pilotInvites).values({
        churchId: ctx.church.id,
        label: input.label,
        tokenHash: hashPilotSecret(token),
        createdAt,
        expiresAt,
      });
      return { id: result.insertId, token, expiresAt };
    }),
  setLaunched: ownerMutation
    .input(z.object({ open: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      await db
        .update(churches)
        .set({ launchedAt: input.open ? new Date() : null })
        .where(eq(churches.id, ctx.church.id));
      return { launched: input.open };
    }),
  revokeInvite: ownerMutation
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      await db
        .update(pilotInvites)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(pilotInvites.id, input.id),
            eq(pilotInvites.churchId, ctx.church.id)
          )
        );
      return { success: true as const };
    }),
});

export const bulletinRouter = router({
  workspace: ownerProcedure.query(async ({ ctx }) =>
    workspace(await database(), ctx.church)
  ),
  save: ownerMutation
    .input(
      z.object({ bulletin: bulletinSchema, revision: revisionSchema })
    )
    .mutation(async ({ ctx, input }) => {
      assertContentAllowed(ctx.church, input.bulletin);
      const db = await database();
      return db.transaction(async tx => {
        const [result] = await tx
          .update(churchBulletins)
          .set({
            draft: input.bulletin,
            revision: input.revision + 1,
            savedAt: new Date(),
          })
          .where(
            and(
              eq(churchBulletins.churchId, ctx.church.id),
              eq(churchBulletins.revision, input.revision)
            )
          );
        if (result.affectedRows !== 1) throw conflict();
        return workspace(tx, ctx.church);
      });
    }),
  publish: ownerMutation
    .input(z.object({ revision: revisionSchema }))
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      return db.transaction(async tx => {
        const [record] = await tx
          .select()
          .from(churchBulletins)
          .where(eq(churchBulletins.churchId, ctx.church.id))
          .limit(1)
          .for("update");
        if (!record || record.revision !== input.revision) throw conflict();
        const parsed = (
          isLaunched(ctx.church) ? bulletinSchema : pilotBulletinSchema
        ).safeParse(record.draft);
        if (!parsed.success)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "The saved draft is invalid. Correct and save it before publishing.",
          });
        const [result] = await tx
          .update(churchBulletins)
          .set({
            published: parsed.data,
            publishedAt: new Date(),
            revision: input.revision + 1,
          })
          .where(
            and(
              eq(churchBulletins.churchId, ctx.church.id),
              eq(churchBulletins.revision, input.revision)
            )
          );
        if (result.affectedRows !== 1) throw conflict();
        return workspace(tx, ctx.church);
      });
    }),
  importFromSheet: ownerMutation
    .input(z.object({ revision: revisionSchema }))
    .mutation(async ({ ctx, input }) => {
      if (!isLaunched(ctx.church))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Open LifeLine to the congregation before loading real content from the team sheet.",
        });
      let loaded;
      try {
        loaded = await loadWeekFromSheet();
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof SheetImportError
              ? error.message
              : "LifeLine couldn't reach the team sheet. Try again in a minute.",
        });
      }
      const db = await database();
      const result = await saveDraft(db, ctx.church, loaded.bulletin, input.revision);
      return { ...result, tab: loaded.tab, skipped: loaded.skipped };
    }),
  member: publicProcedure.query(async ({ ctx }) => {
    const church = await pilotChurch();
    if (!(await hasMemberAccess(ctx, church))) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message:
          "This pilot is restricted to the church owner and authorized testers.",
      });
    }
    const db = await database();
    const [record] = await db
      .select({
        bulletin: churchBulletins.published,
        publishedAt: churchBulletins.publishedAt,
      })
      .from(churchBulletins)
      .where(eq(churchBulletins.churchId, church.id))
      .limit(1);
    return {
      church: churchInfo(church),
      bulletin: record?.bulletin ?? null,
      publishedAt: record?.publishedAt ?? null,
    };
  }),
});

export const connectRouter = router({
  submit: mutationProcedure
    .use(({ ctx, next }) => {
      limitAttempt(ctx, "card");
      return next();
    })
    .input(cardInput)
    .mutation(async ({ ctx, input }) => {
      const church = await pilotChurch();
      if (!(await hasMemberAccess(ctx, church))) throw notAvailable();
      // Bots fill hidden fields; pretend success and store nothing.
      if (input.website) return { success: true as const };
      await recordCard(await database(), church.id, input);
      return { success: true as const };
    }),
  options: publicProcedure.query(() => ({ interests: CARD_INTERESTS })),
  inbox: ownerProcedure.query(async ({ ctx }) => {
    const db = await database();
    return {
      cards: await listCards(db, ctx.church.id),
      emailReady: messagingConfig.emailReady,
      smsReady: messagingConfig.smsReady,
      alertEmails: messagingConfig.alertEmails.length,
      alertPhones: messagingConfig.alertPhones.length,
      teamSheetUrl: `https://docs.google.com/spreadsheets/d/${teamSheetId()}/edit`,
    };
  }),
  unread: ownerProcedure.query(async ({ ctx }) =>
    unreadCount(await database(), ctx.church.id)
  ),
  markRead: ownerMutation
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      await db
        .update(connectionCards)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(connectionCards.id, input.id),
            eq(connectionCards.churchId, ctx.church.id),
            isNull(connectionCards.readAt)
          )
        );
      return { success: true as const };
    }),
});

const adsNotAvailable = () =>
  new TRPCError({
    code: "FORBIDDEN",
    message: `${WANT_ADS_LABEL} open when LifeLine is opened to the congregation.`,
  });
const adId = z.object({ id: z.number().int().positive() });

export const adsRouter = router({
  options: publicProcedure.query(() => ({
    label: WANT_ADS_LABEL,
    days: AD_DAYS,
    tithePercent: TITHE_PERCENT,
    rules: [...AD_RULES],
    disclaimer: AD_DISCLAIMER,
    maxPhotos: MAX_PHOTOS,
    reportReasons: [...REPORT_REASONS],
    categories: AD_CATEGORIES.map(value => ({ value, label: CATEGORY_LABELS[value] })),
  })),
  list: publicProcedure.query(async ({ ctx }) => {
    const church = await pilotChurch();
    if (!(await hasMemberAccess(ctx, church))) throw adsNotAvailable();
    const db = await database();
    return withPhotos(db, await listLiveAds(db, church.id));
  }),
  submit: mutationProcedure
    .use(({ ctx, next }) => {
      limitAttempt(ctx, "ad");
      return next();
    })
    .input(adInput)
    .mutation(async ({ ctx, input }) => {
      const church = await pilotChurch();
      if (!(await hasMemberAccess(ctx, church))) throw adsNotAvailable();
      // Bots fill hidden fields; pretend success and store nothing.
      if (input.website) return { success: true as const };
      await recordAd(await database(), church.id, input);
      return { success: true as const };
    }),
  queue: ownerProcedure.query(async ({ ctx }) => {
    const db = await database();
    return withPhotos(db, await listAllAds(db, ctx.church.id));
  }),
  pending: ownerProcedure.query(async ({ ctx }) =>
    pendingAdCount(await database(), ctx.church.id)
  ),
  approve: ownerMutation.input(adId).mutation(async ({ ctx, input }) => {
    await approveAd(await database(), ctx.church.id, input.id);
    return { success: true as const };
  }),
  remove: ownerMutation.input(adId).mutation(async ({ ctx, input }) => {
    await removeAd(await database(), ctx.church.id, input.id);
    return { success: true as const };
  }),
  report: mutationProcedure
    .use(({ ctx, next }) => {
      limitAttempt(ctx, "ad");
      return next();
    })
    .input(reportInput)
    .mutation(async ({ ctx, input }) => {
      const church = await pilotChurch();
      if (!(await hasMemberAccess(ctx, church))) throw adsNotAvailable();
      await reportAd(await database(), church.id, input);
      // Same answer either way, so the endpoint can't be used to probe ads.
      return { success: true as const };
    }),
  keep: ownerMutation.input(adId).mutation(async ({ ctx, input }) => {
    await clearAdReport(await database(), ctx.church.id, input.id);
    return { success: true as const };
  }),
});

/**
 * Photo bytes for /api/ads/photo/:id. Members see photos of approved, unexpired ads;
 * the owner also sees photos on ads waiting for approval.
 */
export async function adPhotoFor(ctx: TrpcContext, photoId: number) {
  const church = await pilotChurch();
  const row = await photoWithAd(await database(), photoId);
  if (!row || row.churchId !== church.id) return null;
  if (isOwner(ctx, church)) return row.status === "removed" ? null : row.data;
  const live =
    row.status === "approved" && row.expiresAt && new Date(row.expiresAt).getTime() > Date.now();
  if (!live || !(await hasMemberAccess(ctx, church))) return null;
  return row.data as Buffer;
}

/** Owner, or a Google-verified address the owner approved (in LifeLine, or in ALERT_SENDER_EMAILS). */
async function canSendAlerts(ctx: TrpcContext, church: ChurchRow) {
  if (isOwner(ctx, church)) return true;
  const email = ctx.user?.email?.toLowerCase() ?? "";
  if (!email || !ctx.user || ctx.user.id <= 0 || ctx.user.loginMethod !== "google") return false;
  return pushConfig.senderEmails.includes(email) || isLeader(await database(), church.id, email);
}
const senderProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const church = await pilotChurch();
  if (!(await canSendAlerts(ctx, church)))
    throw new TRPCError({ code: "FORBIDDEN", message: "This page is for approved church leaders. Ask Bishop Odom to add your email." });
  return next({ ctx: { ...ctx, church } });
});

/** The owner's list of approved leaders. */
export const leadersRouter = router({
  list: ownerProcedure.query(async ({ ctx }) => listLeaders(await database(), ctx.church.id)),
  add: ownerMutation.input(leaderInput).mutation(async ({ ctx, input }) => {
    await addLeader(await database(), ctx.church.id, input.email);
    return { success: true as const };
  }),
  remove: ownerMutation.input(leaderInput).mutation(async ({ ctx, input }) => {
    await removeLeader(await database(), ctx.church.id, input.email);
    return { success: true as const };
  }),
});

export const pushRouter = router({
  /** Tells the phone app whether to ask members for alert permission. */
  config: publicProcedure.query(() => ({ registration: pushConfig.registration })),
  register: mutationProcedure
    .use(({ ctx, next }) => {
      limitAttempt(ctx, "push");
      return next();
    })
    .input(registerInput)
    .mutation(async ({ input }) => {
      const church = await pilotChurch();
      if (!pushConfig.registration) return { success: false as const };
      await saveDevice(await database(), church.id, input);
      return { success: true as const };
    }),
  status: senderProcedure.query(async ({ ctx }) => {
    const db = await database();
    return {
      androidReady: pushConfig.androidReady,
      iosReady: pushConfig.iosReady,
      registration: pushConfig.registration,
      devices: await deviceCounts(db, ctx.church.id),
      recent: await recentAlerts(db, ctx.church.id),
      isOwner: isOwner(ctx, ctx.church),
    };
  }),
  send: senderProcedure
    .use(({ ctx, next }) => {
      requireMutationHeader(ctx);
      return next();
    })
    .input(alertInput)
    .mutation(async ({ ctx, input }) => {
      if (!pushConfig.androidReady && !pushConfig.iosReady)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Alerts aren't set up yet. The Firebase and Apple keys still need to be added.",
        });
      const link = `${ENV.appUrl}/c/wholelife`;
      const who = ctx.user.email || ctx.user.name || "church leader";
      return sendAlert(await database(), ctx.church.id, input, who, link);
    }),
});

/** Used by the Twilio prayer-line routes (no user session there). */
export const prayerLineDeps = {
  database,
  churchId: async () => (await pilotChurch()).id,
};

export const prayerRouter = router({
  list: senderProcedure.query(async ({ ctx }) => listPrayerMessages(await database(), ctx.church.id)),
  setStatus: senderProcedure
    .use(({ ctx, next }) => {
      requireMutationHeader(ctx);
      return next();
    })
    .input(z.object({ id: z.number().int().positive(), status: z.enum(["new", "prayed"]) }))
    .mutation(async ({ ctx, input }) => {
      await (await database())
        .update(prayerMessages)
        .set({ status: input.status })
        .where(and(eq(prayerMessages.id, input.id), eq(prayerMessages.churchId, ctx.church.id)));
      return { success: true as const };
    }),
});

/** Voicemail audio for a signed-in leader (owner or approved alert sender). */
export async function prayerRecordingFor(ctx: TrpcContext, id: number, res: Response) {
  const church = await pilotChurch();
  if (!ctx.user || !(await canSendAlerts(ctx, church))) return res.status(404).end();
  return streamRecording(await database(), church.id, id, res, ctx.req);
}

// ---- Staff check-in (leaders and paid volunteers) ----

const staffCookieOptions = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };
function staffCookie(ctx: TrpcContext) {
  try {
    return parse(ctx.req.headers.cookie ?? "")[STAFF_COOKIE] ?? null;
  } catch {
    return null;
  }
}
const wrongPin = () => new TRPCError({ code: "FORBIDDEN", message: "That PIN didn't match. Check it and try again." });
// Everyone at church shares one Wi-Fi address, so PIN guesses and taps are limited separately.
const pinMutation = mutationProcedure.use(({ ctx, next }) => {
  limitAttempt(ctx, "checkin");
  return next();
});
const punchMutation = mutationProcedure.use(({ ctx, next }) => {
  limitAttempt(ctx, "punch");
  return next();
});
async function whoIs(person: { id: number; name: string; role: "leader" | "paid_volunteer" }) {
  const db = await database();
  return {
    name: person.name,
    role: ROLE_LABELS[person.role],
    last: await lastPunch(db, person.id),
  };
}
const staffId = z.object({ id: z.number().int().positive() });

export const checkinRouter = router({
  /** The person this phone remembers, or null. */
  me: publicProcedure.query(async ({ ctx }) => {
    const church = await pilotChurch();
    const person = await staffFromToken(await database(), church.id, staffCookie(ctx));
    return person ? whoIs(person) : null;
  }),
  /** Type a PIN once; the phone remembers the person after that. */
  identify: pinMutation.input(pinInput).mutation(async ({ ctx, input }) => {
    const church = await pilotChurch();
    const person = await staffFromPin(await database(), church.id, input.pin);
    if (!person) throw wrongPin();
    ctx.res.cookie(STAFF_COOKIE, deviceToken(person.id, person.pinHash), {
      ...staffCookieOptions,
      maxAge: STAFF_COOKIE_MS,
    });
    return whoIs(person);
  }),
  forget: mutationProcedure.mutation(({ ctx }) => {
    ctx.res.clearCookie(STAFF_COOKIE, staffCookieOptions);
    return { success: true as const };
  }),
  punch: punchMutation.input(punchInput).mutation(async ({ ctx, input }) => {
    const church = await pilotChurch();
    const db = await database();
    const person = await staffFromToken(db, church.id, staffCookie(ctx));
    if (!person)
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Enter your PIN to check in." });
    const result = await recordPunch(db, church.id, person.id, input);
    return { ...result, name: person.name };
  }),

  // Leaders' view: the owner or an approved alert sender (e.g. the church administrator).
  overview: senderProcedure
    .input(z.object({ days: z.number().int().min(1).max(366).default(31) }).optional())
    .query(async ({ ctx, input }) => {
      const db = await database();
      return {
        staff: await listStaff(db, ctx.church.id),
        checkins: await recentCheckins(db, ctx.church.id, input?.days ?? 31),
        site: await getSite(db, ctx.church.id),
        defaultRadius: DEFAULT_RADIUS_METERS,
      };
    }),
  addStaff: senderProcedure
    .use(({ ctx, next }) => {
      requireMutationHeader(ctx);
      return next();
    })
    .input(staffInput)
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      const pin = await newPin(db, ctx.church.id);
      await db.insert(staffMembers).values({
        churchId: ctx.church.id,
        name: input.name,
        role: input.role,
        pinHash: hashPin(ctx.church.id, pin),
        createdAt: new Date(),
      });
      return { name: input.name, pin };
    }),
  /** New PIN; phones signed in with the old one must re-enter. */
  resetPin: senderProcedure
    .use(({ ctx, next }) => {
      requireMutationHeader(ctx);
      return next();
    })
    .input(staffId)
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      const pin = await newPin(db, ctx.church.id);
      const [result] = await db
        .update(staffMembers)
        .set({ pinHash: hashPin(ctx.church.id, pin) })
        .where(and(eq(staffMembers.id, input.id), eq(staffMembers.churchId, ctx.church.id)));
      if (result.affectedRows !== 1) throw new TRPCError({ code: "NOT_FOUND", message: "Person not found." });
      return { pin };
    }),
  setActive: senderProcedure
    .use(({ ctx, next }) => {
      requireMutationHeader(ctx);
      return next();
    })
    .input(staffId.extend({ active: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await (await database())
        .update(staffMembers)
        .set({ active: input.active })
        .where(and(eq(staffMembers.id, input.id), eq(staffMembers.churchId, ctx.church.id)));
      return { success: true as const };
    }),
  setSite: senderProcedure
    .use(({ ctx, next }) => {
      requireMutationHeader(ctx);
      return next();
    })
    .input(siteInput)
    .mutation(async ({ ctx, input }) => {
      const site = {
        latitude: input.latitude,
        longitude: input.longitude,
        radius: input.radius ?? DEFAULT_RADIUS_METERS,
      };
      await saveSite(await database(), ctx.church.id, site);
      return site;
    }),
});

// ---- Prayer Wall ----

const itemId = z.object({ id: z.number().int().positive() });
const notOpenYet = (what: string) =>
  new TRPCError({ code: "FORBIDDEN", message: `${what} opens when LifeLine is opened to the congregation.` });
const memberMutation = (operation: "wall" | "pray" | "signup", what: string) =>
  mutationProcedure.use(async ({ ctx, next }) => {
    limitAttempt(ctx, operation);
    const church = await pilotChurch();
    if (!(await hasMemberAccess(ctx, church))) throw notOpenYet(what);
    return next({ ctx: { ...ctx, church } });
  });
const leaderMutation = senderProcedure.use(({ ctx, next }) => {
  requireMutationHeader(ctx);
  return next();
});

export const wallRouter = router({
  list: publicProcedure.query(async ({ ctx }) => {
    const church = await pilotChurch();
    if (!(await hasMemberAccess(ctx, church))) throw notOpenYet("The Prayer Wall");
    return listWall(await database(), church.id);
  }),
  submit: memberMutation("wall", "The Prayer Wall")
    .input(prayerInput)
    .mutation(async ({ ctx, input }) => {
      // Bots fill hidden fields; pretend success and store nothing.
      if (!input.website) await recordPrayer(await database(), ctx.church.id, input);
      return { success: true as const };
    }),
  pray: memberMutation("pray", "The Prayer Wall")
    .input(itemId)
    .mutation(async ({ ctx, input }) => {
      await addPrayer(await database(), ctx.church.id, input.id);
      return { success: true as const };
    }),
  queue: senderProcedure.query(async ({ ctx }) => listForLeaders(await database(), ctx.church.id)),
  waiting: senderProcedure.query(async ({ ctx }) => waitingCount(await database(), ctx.church.id)),
  approve: leaderMutation.input(itemId).mutation(async ({ ctx, input }) => {
    await approvePrayer(await database(), ctx.church.id, input.id);
    return { success: true as const };
  }),
  remove: leaderMutation.input(itemId).mutation(async ({ ctx, input }) => {
    await removePrayer(await database(), ctx.church.id, input.id);
    return { success: true as const };
  }),
});

// ---- Event sign-ups ----

export const eventsRouter = router({
  signup: memberMutation("signup", "Event sign-up")
    .input(signupInput)
    .mutation(async ({ ctx, input }) => {
      if (input.website) return { token: randomBytes(24).toString("hex") };
      const db = await database();
      const { published } = await workspace(db, ctx.church);
      const saved = await saveSignup(db, ctx.church.id, published, input);
      if (!saved)
        throw new TRPCError({ code: "NOT_FOUND", message: "Sign-up for this event has closed. Please see the church office." });
      return saved;
    }),
  cancel: memberMutation("signup", "Event sign-up")
    .input(cancelInput)
    .mutation(async ({ ctx, input }) => {
      await cancelSignup(await database(), ctx.church.id, input.token);
      return { success: true as const };
    }),
  signups: senderProcedure.query(async ({ ctx }) => signupsByEvent(await database(), ctx.church.id)),
  remove: leaderMutation.input(itemId).mutation(async ({ ctx, input }) => {
    await removeSignup(await database(), ctx.church.id, input.id);
    return { success: true as const };
  }),
});

// ---- Group chats ----

const chatCookie = (ctx: TrpcContext) => {
  try {
    return parse(ctx.req.headers.cookie ?? "")[chat.CHAT_COOKIE] ?? null;
  } catch {
    return null;
  }
};
/** The owner always; anyone else only with a code, and only once the owner opens the chats. */
async function chatViewer(ctx: TrpcContext, church: ChurchRow): Promise<chat.Viewer | null> {
  if (isOwner(ctx, church)) return { personId: chat.OWNER_PERSON, name: "Bishop Odom", owner: true };
  const db = await database();
  if (!(await chat.chatsOpen(db, church.id))) return null;
  const person = await chat.personFromToken(db, church.id, chatCookie(ctx));
  return person ? { personId: person.id, name: person.name, owner: false } : null;
}
const chatProcedure = publicProcedure.use(async ({ ctx, next }) => {
  const church = await pilotChurch();
  const viewer = await chatViewer(ctx, church);
  if (!viewer) throw new TRPCError({ code: "UNAUTHORIZED", message: "Enter your group code to open the chats." });
  return next({ ctx: { ...ctx, church, viewer } });
});
const chatMutation = chatProcedure.use(({ ctx, next }) => {
  requireMutationHeader(ctx);
  limitAttempt(ctx, "chat");
  return next();
});
const notInGroup = () => new TRPCError({ code: "FORBIDDEN", message: "That isn't available to you in this group." });
const done = (ok: boolean) => {
  if (!ok) throw notInGroup();
  return { success: true as const };
};
const personRef = z.object({ personId: z.number().int().positive() });

export const chatRouter = router({
  /** closed = the owner hasn't opened the chats; signin = this phone needs a code. */
  me: publicProcedure.query(async ({ ctx }) => {
    const church = await pilotChurch();
    const viewer = await chatViewer(ctx, church);
    if (viewer) return { state: viewer.owner ? ("owner" as const) : ("member" as const), name: viewer.name };
    return { state: (await chat.chatsOpen(await database(), church.id)) ? ("signin" as const) : ("closed" as const), name: "" };
  }),
  signIn: pinMutation
    .input(z.object({ code: z.string().regex(/^\d{6}$/, "Enter your 6-digit code.") }))
    .mutation(async ({ ctx, input }) => {
      const church = await pilotChurch();
      const db = await database();
      const person = (await chat.chatsOpen(db, church.id)) ? await chat.personFromCode(db, church.id, input.code) : null;
      if (!person) throw new TRPCError({ code: "FORBIDDEN", message: "That code didn't match. Check it and try again." });
      ctx.res.cookie(chat.CHAT_COOKIE, chat.chatToken(person.id, person.codeHash!), { ...staffCookieOptions, maxAge: chat.CHAT_COOKIE_MS });
      return { name: person.name as string };
    }),
  signOut: mutationProcedure.mutation(({ ctx }) => {
    ctx.res.clearCookie(chat.CHAT_COOKIE, staffCookieOptions);
    return { success: true as const };
  }),
  groups: chatProcedure.query(async ({ ctx }) => {
    const db = await database();
    if (ctx.viewer.owner) await chat.ensureGroups(db, ctx.church.id);
    return chat.listGroups(db, ctx.church.id, ctx.viewer);
  }),
  thread: chatProcedure.input(z.object({ groupId: z.number().int().positive() })).query(async ({ ctx, input }) => {
    const found = await chat.thread(await database(), ctx.church.id, ctx.viewer, input.groupId);
    if (!found) throw notInGroup();
    return found;
  }),
  post: chatMutation.input(chat.postInput).mutation(async ({ ctx, input }) => done(await chat.post(await database(), ctx.church.id, ctx.viewer, input))),
  answer: chatMutation.input(chat.answerInput).mutation(async ({ ctx, input }) => done(await chat.answer(await database(), ctx.church.id, ctx.viewer, input))),
  remove: chatMutation.input(itemId).mutation(async ({ ctx, input }) => done(await chat.removeMessage(await database(), ctx.church.id, ctx.viewer, input.id))),
  report: chatMutation.input(itemId).mutation(async ({ ctx, input }) => done(await chat.reportMessage(await database(), ctx.church.id, ctx.viewer, input.id))),

  // Only the owner manages who is in the chats.
  admin: ownerProcedure.query(async ({ ctx }) => {
    const db = await database();
    await chat.ensureGroups(db, ctx.church.id);
    return chat.chatAdmin(db, ctx.church.id);
  }),
  setOpen: ownerMutation.input(z.object({ open: z.boolean() })).mutation(async ({ ctx, input }) => {
    await chat.setChatsOpen(await database(), ctx.church.id, input.open);
    return { success: true as const };
  }),
  addPeople: ownerMutation
    .input(z.object({ text: z.string().min(1, "Paste or type at least one name.").max(30000), group: z.string().max(80).optional() }))
    .mutation(async ({ ctx, input }) => chat.importRoster(await database(), ctx.church.id, input.text, input.group)),
  setMember: ownerMutation
    .input(personRef.extend({ groupId: z.number().int().positive(), role: z.enum(["leader", "member", "out"]) }))
    .mutation(async ({ ctx, input }) => {
      await chat.setMember(await database(), ctx.church.id, input.groupId, input.personId, input.role);
      return { success: true as const };
    }),
  makeCode: ownerMutation.input(personRef).mutation(async ({ ctx, input }) => {
    const made = await chat.makeCode(await database(), ctx.church.id, input.personId);
    if (!made) throw new TRPCError({ code: "NOT_FOUND", message: "Person not found." });
    return made;
  }),
  removePerson: ownerMutation.input(personRef).mutation(async ({ ctx, input }) => {
    await chat.removePerson(await database(), ctx.church.id, input.personId);
    return { success: true as const };
  }),
});

// ---- Serving reminders ----

export const servingRouter = router({
  overview: senderProcedure.query(async ({ ctx }) => ({
    ...(await serving.servingOverview(await database(), ctx.church.id)),
    isOwner: isOwner(ctx, ctx.church),
  })),
  setOn: ownerMutation.input(z.object({ on: z.boolean() })).mutation(async ({ ctx, input }) => {
    await serving.setReminders(await database(), ctx.church.id, input.on);
    return { success: true as const };
  }),
});

// ---- Church texts ----

export const textsRouter = router({
  number: publicProcedure.query(async () => {
    const db = await database();
    return { number: await mainNumber(db), approved: Boolean(await churchTextNumber(db)) };
  }),
  join: memberMutation("signup", "Church texts")
    .input(serving.joinInput)
    .mutation(async ({ ctx, input }) => {
      if (!input.website && !(await serving.join(await database(), ctx.church.id, input)))
        throw new TRPCError({ code: "CONFLICT", message: "We already have a different number for that name. Please see the church office to change it." });
      return { success: true as const };
    }),
  overview: senderProcedure.query(async ({ ctx }) => ({
    ...(await texts.overview(await database(), ctx.church.id)),
    isOwner: isOwner(ctx, ctx.church),
  })),
  send: leaderMutation.input(texts.sendInput).mutation(async ({ ctx, input }) => {
    const result = await texts.send(await database(), ctx.church.id, input);
    if ("problem" in result) throw new TRPCError({ code: "PRECONDITION_FAILED", message: result.problem });
    return result;
  }),
  save: leaderMutation.input(serving.contactInput).mutation(async ({ ctx, input }) => {
    await serving.saveContact(await database(), ctx.church.id, input);
    return { success: true as const };
  }),
  remove: leaderMutation.input(itemId).mutation(async ({ ctx, input }) => {
    await serving.removeContact(await database(), ctx.church.id, input.id);
    return { success: true as const };
  }),
  test: leaderMutation.input(itemId).mutation(async ({ ctx, input }) => {
    const db = await database();
    if (!(await churchTextNumber(db))) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The church text number isn't set up yet." });
    if (!(await serving.sendTest(db, ctx.church.id, input.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Person not found." });
    return { success: true as const };
  }),
  setNumber: ownerMutation.input(z.object({ phone: z.string().max(40) })).mutation(async ({ input }) => {
    const phone = input.phone.trim() ? serving.toE164(input.phone) : "";
    if (phone === null) throw new TRPCError({ code: "BAD_REQUEST", message: "Enter the 10-digit number." });
    if (phone === PRAYER_LINE_NUMBER) throw new TRPCError({ code: "BAD_REQUEST", message: "That is the prayer line. Church texts need their own number." });
    const db = await database();
    // A different number needs its own approval before it can text.
    if (phone !== (await mainNumber(db))) await setTextsApproved(db, false);
    await setChurchTextNumber(db, phone);
    return { success: true as const };
  }),
  setApproved: ownerMutation.input(z.object({ approved: z.boolean() })).mutation(async ({ input }) => {
    await setTextsApproved(await database(), input.approved);
    return { success: true as const };
  }),
  setPrayerMenu: ownerMutation.input(z.object({ on: z.boolean() })).mutation(async ({ input }) => {
    await setPrayerLineNewMenu(await database(), input.on);
    return { success: true as const };
  }),
  setDesk: ownerMutation.input(personInput).mutation(async ({ input }) => {
    const phone = serving.toE164(input.phone);
    if (!phone) throw new TRPCError({ code: "BAD_REQUEST", message: "Enter a 10-digit phone number." });
    await setDeskPerson(await database(), input.desk, { name: input.name, phone });
    return { success: true as const };
  }),
});

// ---- Recorded prayers ----

/** Leaders always; the church family once the owner opens it. */
async function canHearPrayers(ctx: TrpcContext, church: ChurchRow) {
  if (ctx.user && (await canSendAlerts(ctx, church))) return true;
  return (await hasMemberAccess(ctx, church)) && voice.isOpen(await database(), church.id);
}
export const voiceRouter = router({
  list: publicProcedure.query(async ({ ctx }) => {
    const church = await pilotChurch();
    if (!(await canHearPrayers(ctx, church))) return { open: false as const, items: [] };
    return { open: true as const, items: await voice.list(await database(), church.id) };
  }),
  admin: senderProcedure.query(async ({ ctx }) => {
    const db = await database();
    return { open: await voice.isOpen(db, ctx.church.id), items: await voice.list(db, ctx.church.id, 100), isOwner: isOwner(ctx, ctx.church) };
  }),
  save: leaderMutation.input(voice.saveInput).mutation(async ({ ctx, input }) => {
    if (!(await voice.save(await database(), ctx.church.id, input)))
      throw new TRPCError({ code: "BAD_REQUEST", message: "That file can't be played here. Please choose a voice memo or an MP3." });
    return { success: true as const };
  }),
  remove: leaderMutation.input(itemId).mutation(async ({ ctx, input }) => {
    await voice.remove(await database(), ctx.church.id, input.id);
    return { success: true as const };
  }),
  setOpen: ownerMutation.input(z.object({ open: z.boolean() })).mutation(async ({ ctx, input }) => {
    await voice.setOpen(await database(), ctx.church.id, input.open);
    return { success: true as const };
  }),
});
/** The new front page and its short weekly videos. */
export const frontRouter = router({
  get: publicProcedure.query(async ({ ctx }) => {
    const church = await pilotChurch();
    if (!(await hasMemberAccess(ctx, church))) return { on: false, clips: [] };
    const db = await database();
    return { on: await front.isOn(db, church.id), clips: await front.clips(db, church.id) };
  }),
  admin: senderProcedure.query(async ({ ctx }) => {
    const db = await database();
    return { on: await front.isOn(db, ctx.church.id), clips: await front.clips(db, ctx.church.id), isOwner: isOwner(ctx, ctx.church) };
  }),
  saveClips: leaderMutation.input(clipsInput).mutation(async ({ ctx, input }) => {
    await front.saveClips(await database(), ctx.church.id, input.clips);
    return { success: true as const };
  }),
  setOn: ownerMutation.input(z.object({ on: z.boolean() })).mutation(async ({ ctx, input }) => {
    await front.setOn(await database(), ctx.church.id, input.on);
    return { success: true as const };
  }),
});
export async function voicePrayerFor(ctx: TrpcContext, id: number, res: Response) {
  const church = await pilotChurch();
  if (!(await canHearPrayers(ctx, church))) return res.status(404).end();
  return voice.stream(await database(), church.id, id, ctx.req, res);
}
