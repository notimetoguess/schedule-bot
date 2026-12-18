import { Markup, type Telegraf } from "telegraf";
import { AuthenticatedReads } from "../../auth/authenticated-reads.js";
import { AuthStoreUnavailableError } from "../../auth/auth-store.js";
import { WebDkError, type WebDkClient } from "../../integrations/webdk.js";
import { SlidingWindowRateLimiter } from "../../shared/rate-limiter.js";
import { profileText, renderResultPage, resultPages } from "../../student/presentation.js";
import type { Results, ResultStore } from "../../student/result-store.js";
import { showLogin, userKey } from "../helpers/auth.js";
import { rateLimitMessage } from "../helpers/replies.js";
import { isTelegramNotModified, clearTransient, withSessionLock } from "../helpers/session.js";
import { semesterKeyboard } from "../keyboards/semester.keyboard.js";
import type { BotContext, BotDependencies } from "../types.js";

const prompt = "Оберіть семестр";
const stale = "Ці кнопки застаріли. Оновіть результати: /success";
const back = Markup.inlineKeyboard([[Markup.button.callback("‹ До меню", "menu:back")]]);

function picker(results: Results) {
  const choices = Array.from(results.semesters, ([id, rows]) => ({ id, name: rows[0]!.semesterName }));
  choices.sort((left, right) => left.id - right.id);
  return semesterKeyboard(choices, id => `grades:${results.handle}:${id}:0`);
}

function pagination(handle: string, semester: number, page: number, total: number) {
  const prefix = `grades:${handle}:${semester}:`;
  const arrows = [];
  if (page > 0) arrows.push(Markup.button.callback("‹ Назад", prefix + (page - 1)));
  if (page + 1 < total) arrows.push(Markup.button.callback("Далі ›", prefix + (page + 1)));
  return Markup.inlineKeyboard([
    ...(arrows.length ? [arrows] : []),
    [Markup.button.callback("Змінити семестр", "grades:" + handle)],
  ]);
}

export function registerStudentViews(
  bot: Telegraf<BotContext>, client: WebDkClient, dependencies: BotDependencies, store: ResultStore,
) {
  const { authStore } = dependencies;
  const reads = dependencies.scheduleService?.reads ?? new AuthenticatedReads(authStore, client);
  const navigation = new SlidingWindowRateLimiter(15, 30_000);
  const render = dependencies.renderResultPage ?? renderResultPage;

  async function checkSession(userId: string, token: string) {
    if ((await authStore.get(userId))?.accessToken !== token) {
      throw new WebDkError("unauthorized", "Session changed");
    }
  }

  async function navigate(ctx: BotContext, userId: string, chatId: number, token: string, action: string) {
    const match = /^grades:([\w-]{16})(?::(\d+):(\d+))?$/.exec(action);
    const results = match && store.resolve(userId, chatId, token, match[1]!);
    if (!results) { await ctx.reply(stale); return; }
    const photo = ctx.callbackQuery && "message" in ctx.callbackQuery && ctx.callbackQuery.message && "photo" in ctx.callbackQuery.message;
    if (match[2] === undefined) {
      if (photo) await ctx.editMessageCaption(prompt, picker(results));
      else await ctx.editMessageText(prompt, picker(results));
      return;
    }
    const semester = Number(match[2]);
    const index = Number(match[3]);
    const rows = results.semesters.get(semester);
    if (!rows || index >= rows.length) { await ctx.reply(stale); return; }
    const pages = resultPages(rows);
    const page = pages[index];
    if (!page) { await ctx.reply(stale); return; }
    const controls = pagination(results.handle, semester, index, pages.length);
    let image: Buffer | undefined;
    try { image = await render(page); } catch { image = undefined; }
    await checkSession(userId, token);
    if (store.get(userId) !== results) { await ctx.reply(stale); return; }
    if (image) {
      await ctx.editMessageMedia({ type: "photo", media: { source: image }, caption: page.title }, controls);
    } else if (photo) {
      await ctx.deleteMessage();
      await checkSession(userId, token);
      await ctx.reply(page.text, { ...controls, link_preview_options: { is_disabled: true } });
    } else {
      await ctx.editMessageText(page.text, { ...controls, link_preview_options: { is_disabled: true } });
    }
  }

  async function open(ctx: BotContext, action: string) {
    if (ctx.callbackQuery) await ctx.answerCbQuery();
    if (ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from?.id || ctx.inlineMessageId) return;
    const chatId = ctx.chat.id;
    const userId = userKey(ctx);
    await withSessionLock(ctx, async () => {
      try {
        const session = await authStore.get(userId);
        if (!session) throw new WebDkError("unauthorized", "No active session");
        const cached = action.startsWith("grades:");
        const limit = (cached ? navigation : dependencies.requestLimiter).consume(userId);
        if (!limit.allowed) {
          await ctx.reply(rateLimitMessage(limit), { disable_notification: true });
          return;
        }
        if (action === "profile") {
          clearTransient(ctx.session);
          const { token, profile } = await reads.run(userId, async token => ({ token, profile: await client.getProfileSummary(token) }));
          await checkSession(userId, token);
          await ctx.reply(profileText(profile), { ...back, link_preview_options: { is_disabled: true } });
          return;
        }
        if (action === "success") {
          clearTransient(ctx.session);
          const { token, rows } = await reads.run(userId, async token => ({ token, rows: await client.getAssessments(token) }));
          await checkSession(userId, token);
          store.delete(userId);
          if (!rows.length) {
            await ctx.reply("Результатів за семестрами ще немає.", back);
            return;
          }
          await ctx.reply(prompt, picker(store.save(userId, chatId, token, rows)));
          return;
        }

        await navigate(ctx, userId, chatId, session.accessToken, action);
      } catch (error) {
        if (isTelegramNotModified(error)) return;
        if (error instanceof AuthStoreUnavailableError) throw error;
        if (error instanceof WebDkError && error.kind === "unauthorized") {
          store.delete(userId);
          await showLogin(ctx, dependencies, "Потрібна авторизація. Увійдіть і повторіть запит.");
          return;
        }
        const denied = error instanceof WebDkError && error.kind === "forbidden";
        if (denied) store.delete(userId);
        await ctx.reply(denied ? "Немає доступу до цих даних." : "Не вдалося показати дані. Спробуйте пізніше.");
      }
    });
  }

  const openSuccess = (ctx: BotContext) => open(ctx, "success");
  bot.command("success", openSuccess);
  bot.command("profile", ctx => open(ctx, "profile"));
  bot.action(/^student:(success|profile)$/, ctx => open(ctx, ctx.match[1]!));
  bot.action(/^grades:.*$/, ctx => open(ctx, ctx.match[0]));
  return openSuccess;
}
