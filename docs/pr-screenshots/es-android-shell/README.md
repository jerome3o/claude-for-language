# Spanish app — wave 1 shell (Roborazzi, phone 412×915dp)

Rendered by `android-lab/es-app/src/test/…/EsScreenshots.kt` (`./gradlew :es-app:recordRoborazziDebug`).
Sample content is made up (a test learner, everyday Spain vocabulary).

![登录](es-01-sign-in.png)
登录 — sign in with Google (PKCE code exchange, `app=es`), invite-only note.

![登录 — not a Spanish account](es-02-sign-in-not-es.png)
A session that isn't the e-mail's Spanish account is refused (checked at `GET /api/es/me`).

![首页](es-03-home.png)
首页 — today's Spanish cards (shared `StudyQueue`), new / learning / review, and the three v1 features as "即将推出".

![首页 — all done](es-04-home-all-done.png)
Nothing left today; ratings waiting to upload are counted in the sync line.

![首页 — empty, signed out](es-05-home-empty-signed-out.png)
No cards yet, and the session expired (banner with 重新登录; local data kept).

![学习 — front](es-06-study-front.png)
Study card, Spanish → meaning, before 显示答案.

![学习 — revealed](es-07-study-revealed.png)
Revealed: Chinese meaning, example sentence, Chinese explanation, 重来 / 困难 / 良好 / 简单 with the next intervals.

![学习 — Chinese → Spanish](es-08-study-say-it-revealed.png)
The meaning → Spanish card, revealed, with ▶.

![学习 — listening](es-09-study-listening.png)
The listening card (plays at once; ▶ to hear again).

![学习 — done](es-10-study-done.png)
End of today's cards.

![设置](es-11-settings.png)
设置 — account, languages, sync now, send debug report, version, sign out.

![设置 — sign out with unsent ratings](es-12-settings-sign-out-unsynced.png)
Signing out with ratings not uploaded asks first; they stay on the phone.

![首页 — dark](es-13-home-dark.png)
Dark theme.
