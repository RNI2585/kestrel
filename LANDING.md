# RAHADESK landing site

`public/landing/` is served as a static site at `/landing/` when the app is built
and deployed. It is self-contained: `index.html`, three legal pages, `styles.css`
and the screenshot in `assets/`.

## Before submitting to Paddle

1. Replace the GitHub Issues support link in `index.html`, `terms.html`,
   `privacy.html` and `refund.html` with your real support email or contact page
   if you have one. A public support channel is required, but an email is better.
2. If you have a registered business name or address, add it to the legal pages.
3. Review the Terms, Privacy and Refund pages with a qualified adviser. They are
   written as a practical baseline, not legal advice.
4. Deploy the app normally. The landing page will be available at:
   `https://<your-app-domain>/landing/`
5. Use that URL as the Paddle website URL.

## Paddle fields

```text
Website: https://<your-app-domain>/landing/
App Store URL: Not applicable — browser-based web app (PWA)
Google Play: Not listed yet
Apple App Store: Not listed yet
```

If Paddle requires an official store URL, publish to Google Play or the App
Store first. A GitHub Releases APK link is a download page, not an app store
listing, so do not present it as one.

## Deploying the app

- **Cloudflare Pages:** connect the repository, build command `npm run build`,
  output directory `dist`. This is the commercial-safe free option.
- **Vercel:** build command `npm run build`, output directory `dist`. Use Pro if
  you are charging customers, because Hobby is non-commercial.
