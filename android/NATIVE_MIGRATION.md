# Android native migration

## Current milestone: native dashboard foundation

The Android activity owns primary navigation and the home dashboard in
Jetpack Compose. The dashboard displays a bounded read model from the
authenticated app session:

- Catalog and favorite counts.
- The existing preparation checklist.
- Up to three upcoming milestones.

Tapping a native destination opens the matching existing app route.

The dashboard does not create a second source of truth. React and Supabase
remain responsible for catalog data, favorites, checklist synchronization,
and milestone calculation. Only display-safe summary fields cross the
origin-locked bridge.

The authenticated WebView remains a compatibility surface for routes that
have not yet migrated and for session-bound operations. It is not the target
UI architecture.

## Target architecture

- Kotlin and Jetpack Compose own navigation, layout, accessibility, theme,
  and Android interactions.
- Feature repositories expose typed contracts to Compose screens.
- Supabase authentication, authorization, RLS, and business rules remain
  authoritative on the server.
- The WebView bridge is temporary. Native screens must never receive
  access tokens, refresh tokens, service-role credentials, or answer keys.
- Official question text and alternatives must remain faithful to approved
  sources. Native UI must not rewrite or regenerate them.
- Answer attempts and answer checking remain server-side.

## Migration sequence

1. Navigation shell and route synchronization (completed).
2. Native dashboard summary and navigation handoff (first slice completed).
3. Native contest catalog, filters, details, and official source links.
4. Native study area, progress, revision, and question history.
5. Native Radar AI tutor and adaptive study flows.
6. Native favorites, comparison, notifications, profile, and settings.
7. Remove WebView UI routes after parity and migration tests pass. Retain
   isolated embedded web content, such as the YouTube player, only when needed.

## Release gates

- Every migrated screen supports loading, empty, error, offline, and
  authenticated or visitor states as applicable.
- Deep links, back behavior, process recreation, and account switching pass.
- Compose UI tests, Kotlin unit tests, Android lint, release build, CodeQL,
  and emulator smoke tests pass.
- Emulator coverage includes supported Android APIs, process recreation,
  accessibility semantics, and font scaling. Physical-device review is not
  a blocking gate for this migration.
- Security review confirms that no client-side answer key or credential leaks.
- APK and AAB signing identity remains unchanged. Increment release versions
  only when a complete, validated package is ready.

The native dashboard is a migration milestone, not proof of full native
parity or a published Android release. Catalog, study, and account routes
remain on the compatibility surface until their release gates pass.

## Status audit (2026-12-09, `main` @ `ba27dcf`)

This section records the current implementation so the migration can be
tracked against verifiable code.

### Already native (Jetpack Compose)

- Header, five-destination bottom navigation, and theme
  (`NativeHeader.kt`, `NativeAppNavigation.kt`).
- Display-only home dashboard (`NativeDashboardScreen.kt`).
- Contest catalog, favorites, and contest detail
  (`NativeContestCatalogScreen.kt`), using `catalog_page` and
  `catalog_detail` bridge messages.
- Single study question with server-checked answers
  (`study/NativeStudyQuestionRoute.kt`).
- Video lessons list and player
  (`study/NativeStudyVideoLessonsScreen.kt`).
- App updater with SHA-256 verification and FCM service.

### Still rendered by the WebView

React `App.jsx` and `StudyArea.jsx` still render these areas:

- Compare (`comparar`), notices (`avisos`), and admin (`admin`).
- Study overview, question list and practice, performance
  (`desempenho`), focus (`foco`), plan (`plano`), Radar AI tutor
  (`professor`), simulator, official exams, and the video lessons entry.
- Sign-in, sign-up, Google OAuth, and profile. OAuth uses the
  `editalradar://auth-callback` deep link, with PKCE handled in the WebView.
- The Supabase session remains in the WebView. Native study repositories
  call it through the origin-locked bridge; native code never receives tokens.

### Bridge surface today

The bridge currently supports:

- `catalog_page`, `catalog_detail`, and `navigation_state`.
- `open_native_study_question` and
  `open_native_study_video_lessons`.
- `study_response` and `set_theme`.
- `request_fcm_token`, `request_notification_permission`, and
  `show_notification`.

### What finishing the migration requires

Removing the WebView UI is blocked by a prerequisite: a native Supabase
session layer. It must support sign-in, Google sign-in without the WebView,
encrypted token storage, token refresh, account switching, and an offline
queue for favorites, alerts, and tasks.

Until this exists, remaining screens can only be migrated by adding bridge
messages, and the WebView must remain the session host.

Two paths are possible:

1. **Incremental bridge slices:** migrate Compare, Notices, study sections,
   and then the tutor. Each slice is smaller and testable, but the WebView
   remains.
2. **Native session first:** build and security-review authentication and
   token handling, then migrate screens to a native data layer and remove
   the WebView. This path is larger and security-sensitive, but it is the
   only path that completes step 7.
