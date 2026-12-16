import { COOKIE_NAME } from "@shared/const";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { publicProcedure, router } from "./_core/trpc";
import { adsRouter, bulletinRouter, checkinRouter, connectRouter, mutationProcedure, pilotRouter, pushRouter, prayerRouter, wallRouter, eventsRouter, chatRouter, leadersRouter, servingRouter, textsRouter, voiceRouter, frontRouter } from "./church";

export const appRouter = router({
  // Keep the starter health contract; this pilot deliberately has no email/notification feature.
  system: router({
    health: publicProcedure
      .input(z.object({ timestamp: z.number().min(0) }))
      .query(() => ({ ok: true })),
  }),
  auth: router({
    me: publicProcedure.query(({ ctx }) => ctx.user),
    logout: mutationProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  pilot: pilotRouter,
  push: pushRouter,
  prayer: prayerRouter,
  wall: wallRouter,
  events: eventsRouter,
  chat: chatRouter,
  leaders: leadersRouter,
  serving: servingRouter,
  texts: textsRouter,
  voice: voiceRouter,
  front: frontRouter,
  bulletin: bulletinRouter,
  connect: connectRouter,
  ads: adsRouter,
  checkin: checkinRouter,
});

export type AppRouter = typeof appRouter;
