# Android native migration

## Current milestone: native dashboard foundation

The Android activity owns the primary navigation surface and the home dashboard
in Jetpack Compose. The dashboard renders a bounded read model from the already
authenticated app session: catalog and favorite counts, the existing preparation
checklist, and up to three upcoming milestones. Tapping a native destination
hands off to the matching existing app route.

The dashboard does not create a second source of truth. The React/Supabase layer
remains responsible for the catalog, favorites, checklist synchronization, and
milestone calculation; only display-safe summary fields cross the origin-locked
bridge. The authenticated WebView remains a compatibility surface for routes not
yet migrated and for session-bound operations. It is not the target UI
architecture.

## Target architecture

- Kotlin + Jetpack Compose owns app navigation, screen layout, accessibility,
  theme, and Android interactions.
- Feature repositories expose typed contracts to Compose screens.
- Supabase authentication, authorization, RLS, and business rules remain
  authoritative on the server.
- The WebView bridge is a temporary compatibility adapter. Native screens must
  not receive access/refresh tokens, service-role credentials, or answer keys.
- Official question text and alternatives remain faithful to the approved source;
  native UI must not rewrite, normalize, or regenerate them.
- Answer attempts and answer checking remain server-side.

## Migration sequence

1. Navigation shell and route synchronization (completed).
2. Native dashboard summary and navigation handoff (this milestone; first slice
   completed).
3. Native contest catalog, filters, details, and official source links.
4. Native study area, progress, revision, and question history.
5. Native Radar AI tutor and adaptive study flows.
6. Native favorites, comparison, notifications, profile, and settings.
7. Remove WebView UI routes after parity and migration tests pass; retain only
   narrowly justified embedded web content such as the isolated YouTube player
   where required.

## Release gates

- Every migrated screen has loading, empty, error, offline, and
  authenticated/visitor states as applicable.
- Navigation deep links, back behavior, process recreation, and account switching
  are tested.
- Compose UI tests, Kotlin unit tests, Android lint, release build, CodeQL, and
  emulator smoke pass.
- Emulator coverage exercises the supported Android API matrix, process
  recreation, accessibility semantics, and font scaling; physical-device review
  is not a blocking gate for this migration.
- Security review confirms no client-side answer key or credential exposure.
- APK/AAB signing identity is unchanged; release version increments only when a
  complete, validated package is ready.

The native dashboard is a migration milestone, not evidence of full native
parity or a published new Android release. Catalog, study, and account routes
remain on the compatibility surface until their own release gates pass.

## Status audit (2026-12-09, `main` @ `ba27dcf`)

This section records what the code actually does today, so the sequence above
can be tracked against facts.

### Already native (Jetpack Compose)
- Header, bottom navigation (5 destinations) and theme (`NativeHeader.kt`,
  `NativeAppNavigation.kt`).
- Home dashboard: display-only summary (`NativeDashboardScreen.kt`).
- Contest catalog, favorites list and contest detail
  (`NativeContestCatalogScreen.kt`), fed by `catalog_page` / `catalog_detail`
  bridge messages.
- Single study question with server-checked answers
  (`study/NativeStudyQuestionRoute.kt`).
- Video lessons list and player (`study/NativeStudyVideoLessonsScreen.kt`).
- App updater (`AppUpdateManager.kt`, SHA-256 verified) and FCM service.

### Still rendered by the WebView (React `App.jsx`, `StudyArea.jsx`)
- **Compare** (`comparar`), **Notices** (`avisos`) and **Admin** (`admin`) pages.
- **Study area**: overview, question list/practice, performance (`desempenho`),
  focus (`foco`), plan (`plano`), Radar AI tutor (`professor`), simulator,
  official exams and the entry point for the native video lessons. Only a single
  question and the video lessons open natively.
- **Account**: sign-in/sign-up, Google OAuth (deep link
  `editalradar://auth-callback`, PKCE handled in the WebView) and profile.
- **Data layer**: the Supabase session lives in the WebView. Native repositories
  (`WebViewStudyQuestionRepository`, `WebViewStudyVideoLessonsRepository`) call
  back into it through the origin-locked bridge; the native side never receives
  tokens.

### Bridge surface today
`catalog_page`, `catalog_detail`, `navigation_state`,
`open_native_study_question`, `open_native_study_video_lessons`,
`study_response`, `set_theme`, `request_fcm_token`,
`request_notification_permission`, `show_notification`.

### What "finished" requires
Sequence step 7 (remove WebView UI routes) is blocked by a prerequisite that is
not in the list above: **a native Supabase session layer** (sign-in, Google
sign-in without the WebView, encrypted token storage, refresh, account
switching, offline queue for favorites/alerts/tasks). Until it exists, every
remaining screen can only be migrated by adding more bridge messages, and the
WebView must stay alive as the session host.

Two valid paths, with different cost and risk:
1. **Bridge slices (incremental):** Compare → Notices → Study area sections →
   Tutor. Each slice is small and testable, but the WebView is never removed.
2. **Native session first:** build and security-review the auth/token layer, then
   migrate screens against a native data layer and finally delete the WebView.
   Larger, security-sensitive, and the only path that reaches step 7.
