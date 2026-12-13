# AGENTS.md

Kestrel is a React + Vite web app packaged for Android with Capacitor 8.

## Commands

- `npm ci` — install dependencies
- `npm run typecheck` — `tsc --noEmit`
- `npm test` — Vitest
- `npm run build` — typecheck then `vite build` into `dist/`
- `npm run android:sync` — `npm run build && cap sync android`
- `cd android && ./gradlew assembleDebug` — debug APK

## Mobile agent testers

The `mobile-agent-testers` skill is vendored in `.agents/skills/`. When the
testers repo is created from `pierridotite/mobile-agent-testers`, configure it
with:

- `source_repo=RNI2585/kestrel`
- `app_dir=.`
- `app_id=com.kestrel.terminal` (`appId` in `capacitor.config.ts`, matching
  `applicationId` in `android/app/build.gradle`)
- framework detection resolves to `capacitor`; the build is `npm install`,
  `npm run build`, `npx cap sync android`, then `gradlew assembleDebug`

This project is Android only — there is no `ios/` directory — so skip the iOS
jobs with `-f ios_personas=none`.
