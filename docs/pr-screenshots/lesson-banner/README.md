# Scheduled lessons — the "join the lesson" banner

Phone viewport (412×915, 2×), seed data only (generic test accounts).

## Web

![Home: the banner while a lesson is on, and the next-lesson line](01-home-banner-now.png)
Home (student): "📞 Lesson with Teacher now · Join" above the page (in the page flow, it covers nothing) and "📅 Next lesson with Teacher: Today …".

![Another page: a lesson starting in 5 minutes](02-banner-soon-other-page.png)
Any main page: after ✕ on the first lesson, another tutor's lesson that starts in 5 minutes ("in 5 min").

![Join while offline](03-banner-offline-join.png)
Join while offline: the banner says joining needs the network (the list itself is cached on the device).

![The student's tutor page](04-student-tutor-page-next-lesson.png)
The student's page for their tutor: the next-lesson line under the header.

![The tutor's student page](05-tutor-student-page-top.png)
The tutor sees the banner too, and "📅 Next lesson: Today …" under the student's name.

![The tutor's Lessons section](06-tutor-lessons-section.png)
The tutor's **Lessons** section: upcoming slots (🗑 cancels one), "Show all", **＋ Add**.

![＋ Add](07-tutor-add-lesson-sheet.png)
＋ Add: date, time, length, repeat weekly × N, note — the Save row in `.sheet-footer`.
