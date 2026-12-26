# 🗓️ The lesson calendar a tutor and a student share

Each of the two says when they are free; the calendar shows where that meets, the tutor books, the
student asks. Built for people in two time zones, one of whom keeps moving. A booked lesson is a row of
`scheduled_lessons`, as before (docs/VIDEO_CALLS.md "Scheduled lessons"), so the "📞 Lesson with … now ·
Join" banner, "Next lesson" and homework due dates need nothing from here.

| Where | |
|---|---|
| Rules (pure) | `shared/calendar/` → Lab `core/…/calendar/`, parity-tested (`parity/fixtures/calendar.ts` → `CalendarParityTest`) |
| Worker | `routes/calendar.ts`, `services/calendar.ts` (who may see what, warnings, pushes), `db/calendar-queries.ts` (all SQL, the atomic booking), booking itself in `routes/scheduled-lessons.ts`; tables: migration 0202 |
| Web | `pages/CalendarPage.tsx`, `components/calendar/`, `hooks/useCalendar.ts`, `api/calendar.ts` |
| Lab | `ui/calendar/`, `data/calls/CalendarStore.kt`, `data/calls/LessonTimePush.kt`, `data/api/CalendarApi.kt` |
| MCP | `tools/lesson-calendar.ts` |

**Opened from**: the menu (More → Lessons & homework → Lesson calendar; with several people it lists them
first), the tutor's student page and the learner's tutor page ("Calendar with …"), and Home / the
teacher's Students page when a lesson time waits for an answer.

## Free times

They belong to a **person** and show in every pair they are in. `relationship_id` narrows one entry to one
pair; it is then invisible everywhere else.

- **Weekly hours** (`calendar_weekly`): a weekday, clock times, a zone. An end at or before the start is
  the next morning. `follows` (the default): the clock wherever the person is that day; off: always the
  zone it was given in.
- **Dates** (`calendar_dates`): one stretch, extra free time or not free. With times it stays in the zone
  it was given in; without, it is the whole days where the person is then. Dates count over weekly hours,
  and of two that overlap the one said **last** counts (`set_at`). Given as moments (a drag on the
  calendar), the moments are kept too: a clock time that happens twice doesn't say which was meant.
- **Lessons with anyone** are taken off.

`freeSpans` (`shared/calendar/person.ts`) is the only place this is worked out, on the server.

### What the other person gets

`theirSide` in `services/calendar.ts`, and nothing else: the resulting free spans, whether anything was
said at all, and the zone the person is in on which dates (needed to show their local time). Never the
entries, and never that a time is taken by someone else: it is simply not free, and asking for it gives
the same answer as any other time that isn't free. My own lessons with other people come back to me only
(`my_other_lessons`).

It goes back 35 days (`include_past` lists 30 days of lessons) and on 401, whatever range is asked for
(`VIEW_BACK_MS`, `VIEW_AHEAD_MS`): where someone was last year is not part of planning a lesson.

Every endpoint about a pair starts at `pairFor`: one of the two people, **active** relationship, not
Claude; anything else is a 404. Ending the relationship therefore closes the calendar, its requests and
its lessons at once, and its lessons stop taking up anyone's time. The device drops its copy at the next
404. Deleting an account removes all four tables' rows (`services/admin/delete-user.ts`).

## Time zones

- **Shown** in the zone of the device in hand, named at the top, with the other person's time beside it
  ("Tue 6 Jan, 19:00–20:00" / "03:00–04:00 Wed for Ana"), flags for their night (23:00–07:00) and another
  date, and two rulers beside the grid. 24-hour clock everywhere (`twoTimes`, `labels.ts`).
- **Stored** as clock time + IANA zone, expanded per date. No offset is stored, and `canonicalZone` refuses
  "+08:00", "Etc/GMT-8" and "EST".
- **Clock changes** (`resolveWall`): a time that doesn't exist moves forward by the jump when it is a
  lesson (`instantAt`) and stops at the jump when it is the edge of a range (`edgeAt`), so free hours over
  that night are an hour shorter, not moved. A time that happens twice is the first one.
- `zonedTimeToUtc` (weekly repeats, MCP) uses the same functions. Its earlier version put a skipped
  New York time an hour before the change.

### Travel

Where someone is = their **home** zone (`users.time_zone`, also on the profile) plus **trips**
(`calendar_trips`: first day, last day or none, a zone, and what the weekly hours do there: `clock` = same
clock time, `moment` = same moment as at home). A trip's days are days there.

`travelQuestion` compares where the calendar says they are with the device's zone, by the clock both show
on every day of a year rather than by name (Paris and Berlin are the same place here; Jerusalem and Athens,
which change their clocks two days apart, are not):

| Asked | When | Yes means |
|---|---|---|
| "Is London home?" | no home zone yet | it is saved |
| "You're in Tokyo now" | somewhere else | same clock time / same moment → a trip from today, to the day given or until they say so |
| "Back in London?" | in the home zone while a trip runs | the trip ends |
| "In Tokyo already?" | the zone of a trip starting within a week | the trip starts today |

The question comes once per change and device ("No, just this device" is remembered until the two agree
again). The device only asks: **the home zone changes only when the person changes it** (or, when there is
none yet, with the first free time they give, or the device's own zone, which the apps send as `device_zone`).
The zone a lesson time is given in never counts: a Claude may well book in the other person's. A trip planned beforehand needs no question. Booked lessons are
instants and never move.

Moving home for good (`PUT /api/calendar/home`) has the same two answers; "same moment" ties the hours that
followed to the old zone.

## Booking

- The **tutor** books, moves and cancels. The **student** asks: for a lesson, to move one, to cancel one
  (`lesson_time_requests`). The tutor accepts, declines or **suggests another time**, which hands the turn
  to the student, who can accept, decline or suggest in turn. Whoever asked, or made the last proposal, can
  take it back.
- `rev` counts the proposals of a request; accepting names the one that was seen, so nobody accepts a
  time that has changed.
- **No double booking**, for either person, across pairs: the INSERT / UPDATE that writes a lesson checks
  it in the same statement (`insertLessonsIfFree`, `moveLessonIfFree`, `acceptRequest`). A weekly series is
  booked whole or not at all. Refused with 409 `taken`. This is a hard rule, with no "book anyway": one
  person has one lesson with a tutor or student at a time (group classes are something else,
  docs/GROUP_CLASSES.md). Lessons that already overlapped before it stay, and their notes can be edited;
  only a new time or length is checked.
- A change writes only what was sent, and a new time only if the lesson is still where it was read
  (409 `changed`), so a note never undoes a move the other person has just agreed to.
- **Outside the free times** someone has shared: 409 `outside_free_times` with `outside: ["me", "them"]`,
  until the request is sent again with `outside_ok: true`. The apps show the warning before the tap.
  Someone who has said nothing yet isn't counted; someone who gave only single dates has said it for every
  other week too, until the last of those dates is over (`hasSaidWhen`).
- Booking, moving or cancelling a lesson closes the requests it answers. A request nobody answered in time is
  no longer shown and is closed by the next one, so it never stands in the way.
- At most 20 new requests an hour in a pair (429), and 30 pushes an hour to one person in it; after that the
  calendar changes silently.
- **Pushes** (`tellOther`; Web Push + FCM, type `lesson_calendar`): asked, answered, suggested, taken back,
  booked, moved, cancelled. The time is on the recipient's clock where they will be, with the zone named.
  A change of only the note is no news. All requests of a pair share one notification (the newest replaces
  the last); a booked lesson has its own.

One thing a tutor can work out: a time that is refused even with `outside_ok` is a time the student has a
lesson with someone. That follows from refusing double bookings; the message only says "taken".

## API

`GET /api/calendar` · `GET /api/relationships/:relId/calendar?from&to` (≤ 100 days) ·
`POST|PATCH|DELETE /api/calendar/weekly|dates|trips[/:id]` · `PUT /api/calendar/home` ·
`POST /api/calendar/arrived` · `POST /api/relationships/:relId/lesson-requests` ·
`POST /api/lesson-requests/:id/accept|decline|suggest|withdraw`. Bodies: the header of
`worker/src/routes/calendar.ts` and docs/API.md.

## Offline

Reading works from the last copy (web localStorage per account, Lab JSON cache): my own entries, and each
pair from the week before to five weeks on. Changing anything needs a connection, and the buttons say so.

## Analytics

`calendar.free_times`, `calendar.travel`, `calendar.request`, `lesson_slot.created` / `.changed` (server, so
MCP counts too), `calendar.open`, `calendar.travel_answer`. Kinds, actions and counts; never a zone, a time or
a note.

## Tests

`shared/calendar/calendar.test.ts` (London, New York, Shanghai, Auckland, Kathmandu, Lord Howe across the
changes), `worker/src/routes/__tests__/calendar.test.ts` (access, privacy, booking), `mcp-server/src/tools/
lesson-calendar.test.ts`, `e2e/tests/calendar.spec.ts` (two browsers in two zones, travel), Lab
`CalendarParityTest`, `CalendarScreenTest`.
