# Speakira owner testing guide

Web preview: open the deployed Vercel preview or run `npm run build:web` and serve `dist`.

Desktop UI preview: `npm --prefix apps/desktop run dev` and open `http://127.0.0.1:1420/`.

Native desktop: after Visual Studio Build Tools has MSVC and a Windows SDK, run `npm.cmd --prefix apps/desktop run tauri -- dev`.

Use test accounts and sandbox billing only. Do not enable production billing or rename technical identifiers as part of branding verification.
