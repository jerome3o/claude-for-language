# The Spanish app (`:es-app`)

A separate native Android app for Chinese speakers learning Castilian Spanish — Chinese interface,
`dev.jeromeswannack.chineselearning.es`, launcher name 西语口语 (working name). Server side, accounts and
endpoints: [docs/SPANISH_APP.md](../../docs/SPANISH_APP.md). How it shares code with the Lab app
(`:core`, `:app-common`), its API base + fallback, release and what it deliberately doesn't share:
[android-lab/README.md "The Spanish app"](../README.md#the-spanish-app-es-app-app-common).

```
es/
├── EsApp.kt, MainActivity.kt   singletons, CrashLog (client "es"), sign-in gate (PKCE, app=es) + 3 routes
├── EsConfig.kt                 API base (custom domain + workers.dev fallback), scheme, client ids
├── EsAudio.kt                  ▶ from the offline clip cache
├── audio/                      EsRecorder (🎤 record + Soniox live transcription, es hints, upload fallback,
│                               ▶ a take; shared by every speaking feature), MicPermission, EsLiveTranscription
├── data/                       EsDatabase (the shared mirror entities), EsRepository (sync, ratings → review
│                               events, today's queue), EsStudySession (core selectNext), EsApi (/api/es/*),
│                               EsDebugReport, EsAnalytics (es.* events, es-android), EsUploadWorker, EsPrefs
└── ui/                         Zh.kt (every Chinese string), 登录 / 首页 / 学习 / 设置 screens, Routes.kt
                                SpeakingCard.kt + StudyRoute.kt: 口语卡片 (the Chinese → Spanish card is spoken:
                                core es/EsAnswer.kt checks her words, 会了 / 卡住了)
```

Build and test: `./gradlew :es-app:testDebugUnitTest :es-app:assembleDebug` (from `android-lab/`);
screenshots: `./gradlew :es-app:recordRoborazziDebug` → `es-app/screenshots/`.
