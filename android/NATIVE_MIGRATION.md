# Android native migration

## Current milestone: native dashboard foundation

The Android activity owns the primary navigation surface and the home dashboard in Jetpack Compose. The dashboard renders a bounded read model from the already authenticated app session: catalog and favorite counts, the existing preparation checklist, and up to three upcoming milestones. Tapping a native destination hands off to the matching existing app route.

The dashboard does not create a second source of truth. The React/Supabase layer remains responsible for the catalog, favorites, checklist synchronization, and milestone calculation; only display-safe summary fields cross the origin-locked bridge. The authenticated WebView remains a compatibility surface for routes not yet migrated and for session-bound operations. It is not the target UI architecture.

## Target architecture

- Kotlin + Jetpack Compose owns app navigation, screen layout, accessibility, theme, and Android interactions.
- Feature repositories expose typed contracts to Compose screens.
- Supabase authentication, authorization, RLS, and business rules remain authoritative on the server.
- The WebView bridge is a temporary compatibility adapter. Native screens must not receive access/refresh tokens, service-role credentials, or answer keys.
- Official question text and alternatives remain faithful to the approved source; native UI must not rewrite, normalize, or regenerate them.
- Answer attempts and answer checking remain server-side.

## Migration sequence

1. Navigation shell and route synchronization (completed).
2. Native dashboard summary and navigation handoff (this milestone; first slice completed).
3. Native contest catalog, filters, details, and official source links.
4. Native study area, progress, revision, and question history.
5. Native Radar AI tutor and adaptive study flows.
6. Native favorites, comparison, notifications, profile, and settings.
7. Remove WebView UI routes after parity and migration tests pass; retain only narrowly justified embedded web content such as the isolated YouTube player where required.

## Release gates

- Every migrated screen has loading, empty, error, offline, and authenticated/visitor states as applicable.
- Navigation deep links, back behavior, process recreation, and account switching are tested.
- Compose UI tests, Kotlin unit tests, Android lint, release build, CodeQL, and emulator smoke pass.
- Emulator coverage exercises the supported Android API matrix, process recreation, accessibility semantics, and font scaling; physical-device review is not a blocking gate for this migration.
- Security review confirms no client-side answer key or credential exposure.
- APK/AAB signing identity is unchanged; release version increments only when a complete, validated package is ready.

The native dashboard is a migration milestone, not evidence of full native parity or a published new Android release. Catalog, study, and account routes remain on the compatibility surface until their own release gates pass.
