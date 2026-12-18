# Профіль · /profile

## Goal and scope
Display a read-only summary of the signed-in student. No editing, new HTTP endpoint or public lookup.

## User flow
Choose **Профіль** or send `/profile` in a private chat. Read one Ukrainian message, then return to the menu.

## Implementation strategy and data flow
Use the current student's Bearer token and `POST studentAnketa/studentAnketa2` with `{}` (handled via `WebDkClient.getProfileSummary` and `AuthenticatedReads`). The endpoint returns an array containing the student's record; allow only full name (`fio`), group (`studyGroupName`), course (`courseName`), faculty (`facultyName`), specialty (`specialityName`), education level (`osvitaLevelName`), and institutional `@lntu.edu.ua` / `@*.lntu.edu.ua` email (`email`). Ignore missing values and omit personal or sensitive fields present in the response (`photo`, `dateOfBirth`, `phone`, `addrLocation`, `addrPostal`, `studentCardId`, `sexId`/`sexName`, `countryId`/`countryCode`/`countryName`). The schedule's persisted academic context (`student_profiles`) is not a source for the summary; never add these fields to it.

## Numbered implementation steps
1. Verify redacted `studentAnketa/studentAnketa2` response keys and map only the allowed fields in `src/integrations/webdk.ts`.
2. Register `/profile` and the `student:profile` menu callback in `src/bot/actions/student.actions.ts`, sharing the same private handler and clearing transient session state on open.
3. Format nonempty values as plain text in `src/student/presentation.ts` with link previews disabled and a return button (`‹ До меню`). Return an explicit empty state (`Даних профілю немає.`) if no allowed fields are present.
4. Recheck the active session before sending. Fetch on demand on each opening without caching or persisting profile details.

## Authorization and error handling
Require a matching private sender (`ctx.chat.type === "private"` and `ctx.chat.id === ctx.from.id`) and an active server-side session. Reject group and inline-message callbacks, and never accept a student ID from the caller. Share the per-user coordinator and atomic single renewal (`AuthenticatedReads` + `AuthStore.renew`) for remembered sessions, distinguish 403 denial from temporary outages, preserve valid sessions on outages, and never include raw payloads or tokens in logs or errors.

## Tests and acceptance criteria
Run `npm test`, `npm run typecheck`, and `npm run build`. Verify full redacted `studentAnketa/studentAnketa2` records (including large base64 `photo`, omitted contacts/identifiers, and institutional vs non-institutional emails), partial records (for example, only **Курс: 2 курс**), empty state, malformed data, all WebDk failure kinds, rate limiting, account changes during reads, and session expiry. Verify schedule course parsing (`getStudentProfile`) still works and no profile summary is persisted.
