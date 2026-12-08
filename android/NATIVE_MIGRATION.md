# Android native migration

## Current milestone: native navigation shell

The Android activity now owns the primary navigation surface in Jetpack Compose. The Compose bottom bar replaces the legacy web sidebar on Android and stays synchronized with the existing app route state.

The authenticated WebView remains mounted as a compatibility surface and as the current bridge for session-bound operations. It is not considered the target UI architecture.

## Target architecture

- Kotlin + Jetpack Compose owns app navigation, screen layout, accessibility, theme, and Android interactions.
- Feature repositories expose typed contracts to Compose screens.
- Supabase authentication, authorization, RLS, and business rules remain authoritative on the server.
- The WebView bridge is a temporary compatibility adapter. Native screens must not receive access/refresh tokens, service-role credentials, or answer keys.
- Official question text and alternatives remain faithful to the approved source; native UI must not rewrite, normalize, or regenerate them.
- Answer attempts and answer checking remain server-side.

## Migration sequence

1. Navigation shell and route synchronization (this milestone).
2. Native dashboard using typed, authenticated read models.
3. Native contest catalog, filters, details, and official source links.
4. Native study area, progress, revision, and question history.
5. Native Radar AI tutor and adaptive study flows.
6. Native favorites, comparison, notifications, profile, and settings.
7. Remove WebView UI routes after parity and migration tests pass; retain only narrowly justified embedded web content such as the isolated YouTube player where required.

## Release gates

- Every migrated screen has loading, empty, error, offline, and authenticated/visitor states as applicable.
- Navigation deep links, back behavior, process recreation, and account switching are tested.
- Compose UI tests, Kotlin unit tests, Android lint, release build, CodeQL, and emulator smoke pass.
- Physical-device verification covers supported Android versions and accessibility/font scaling.
- Security review confirms no client-side answer key or credential exposure.
- APK/AAB signing identity is unchanged; release version increments only when a complete, validated package is ready.

A Compose navigation shell is a migration milestone, not evidence of full native parity or a published new Android release.
