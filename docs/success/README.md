# Успішність · /success

## Goal and scope
Show a student's own semester results, including unfinished assessments. This is not a class ranking or a schedule filter.

## User flow
Open **Успішність** in the private menu or send `/success`. Typing `@bot success` offers a private handoff to `/start success`; no results are sent to the originating chat. Choose a semester, then use **Назад**, **Далі** or **Змінити семестр** on the results message.

## Implementation strategy and data flow
Use the signed-in student's Bearer token and `POST testResult/list` with `{}` (handled via `WebDkClient.getAssessments` and `AuthenticatedReads`). Group assessments by numeric `semesterId`, not current course, and normalize/bound both `disciplineName` and `semesterName` (trimming trailing newlines and rejecting empty or oversized values). Render separate cards for each assessment, including exams and coursework (`Курсова робота[ІЗД]`) for the same subject. Show discipline (`disciplineName`), formatted grade (`testRate` + `altTestRate` as `86/100 (ECTS B)`, preserving `0/100 (ECTS F)`, `88/100` without ECTS, or **Не оцінено** when ungraded), assessment type (`studyTypeName` / `testScaleName`), credits (`testResultCredit`, including `"0"` and decimal values such as `"4,5"`), and instructor (`examiner`, wrapping multiple semicolon-separated names or showing **Викладача не призначено** when null). Do not infer a grade from credits.

## Numbered implementation steps
1. Verify redacted `testResult/list` response keys and map assessment rows separately from `getStudentSubjects` in `src/integrations/webdk.ts` so schedule filtering stays unchanged.
2. Build the sorted semester picker and store results in `ResultStore` (`src/student/result-store.ts`), an opaque, five-minute, in-memory cache bound to `(userId, chatId, tokenFingerprint)` and kept strictly separate from public `ScheduleImageStore` routes.
3. Lay out whole cards with Noto Sans and SVG in `src/student/presentation.ts` — highlighting graded lines (`86/100 (ECTS B)`) in smooth light green (`#7ee2a8`) and ungraded **Не оцінено** in muted slate-blue (`#94a8cf`) on `#192645` cards — convert to mobile-friendly JPEG with Sharp, and upload directly to Telegram via `editMessageMedia`. Never publish grade images through `/schedule-images/...`.
4. Route `/success`, `/start success`, the `student:success` menu button, and `@bot success` (private-chat `start_parameter: "success"` handoff only, also documented in inline help) through `src/bot/actions/student.actions.ts`, clearing transient session state on open. Edit pages in place and fall back to paginated plain text budgeted under Telegram's 4,096-character limit on rendering failure.

## Authorization and error handling
Require a matching private sender, chat, and live server-side session before reading or delivering results. Verify handle ownership, session fingerprint, semester ID, and page bounds on each callback, and recheck the live session after async reads and rendering. Invalidate cached results on `/logout`, inline logout, token renewal, or account change. Expired controls prompt reopening `/success`. Retry rejected tokens once with valid remembered credentials via atomic `AuthStore.renew`; deny 403 without retrying. Never log grades or fall back to a general schedule on error.

## Tests and acceptance criteria
Run `npm test`, `npm run typecheck`, and `npm run build` (plus `MONGODB_TEST_URI=... npm test` against a disposable MongoDB for `MongoAuthStore.renew`). With synthetic data matching the 25-key `testResult/list` shape, verify two assessments for one subject, `86/100 (ECTS B)`, `0/100 (ECTS F)` versus ungraded **Не оцінено**, trailing-newline trimming, multi-instructor wrapping, long Ukrainian titles, page changes, text fallback, and switching semesters. Verify a second account, forged/stale/expired callbacks, non-private chats, all WebDk failure kinds, non-persistence, and logout during rendering cannot retrieve or leak data. Confirm private handoff and readability on mobile.
