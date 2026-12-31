# InboxZero Chrome Extension (Manifest V3)

Popup UI, Options & OAuth diagnostics page (`options.html`), and Manifest V3 service worker for bulk Gmail cleanup, modeled on `MarkReadService` and `BatchExecutionService`.

## Stack
- React 18 + TypeScript + Vite
- Tailwind CSS + shadcn/ui-style primitives + Lucide icons
- Framer Motion (`reducedMotion="user"`)

## Local Development
```bash
npm install
npm run dev
```

## Verify & Build
```bash
npm run typecheck
npm test
npm run build
```

Load `clients/chrome-extension/dist` via `chrome://extensions` with Developer Mode enabled.

## Google OAuth Setup (Live Gmail Mode)
Preview mode runs locally without credentials. To enable Live Gmail mode in Chrome, add your Chrome Extension OAuth 2.0 client configuration to `public/manifest.json` using the `https://www.googleapis.com/auth/gmail.modify` scope. Never commit real client secrets or tokens.
