# Claude Code spec: Grounds app fixes (security, audit and review in one)

This one spec replaces `CLAUDE_CODE_Security_Fixes.md` and `CLAUDE_CODE_Audit_Fixes.md`, and adds the leftover items from the first review list. Build it top to bottom: Part A first, then Part B, then Part C. Part D (cleanup and tidy-up) comes last, once the fixes are live.

**If a tournament is coming up soon,** do section 14 (Tournament and crew portal) straight after Part A.

## Why

A review (Dec 10) and a full read-only audit (Dec 11, 2026) of the code, the live database and the error logs found about 60 problems.

**Trust:**
- The app runs a Next.js version with published flaws, one of which can get around the login check.
- Server routes that send email and call the AI rely on that one check alone.
- The spray approval PIN is only checked in the browser. Every login can read the stored PINs, and crew can change any field of an approved spray sheet or any product.

**Spray amounts:**
- A sheet that uses the area's normal tank count shows, prints and deducts **one tank's worth** of product. Blue Fairways (6 tanks) deducts 1/6 of what is sprayed, and Rough (17 tanks) deducts 1/17.
- All six live sheets happen to use typed-in tank counts, so this hasn't hit yet. The next normal sheet will.

**Per-sheet setup:**
- Course, sq ft, water rate, nozzle and PSI typed on a sheet are dropped on save.
- The two Rough sheets for Apr 6 (7.5 and 9 tanks) and the two for Sep 28 are **not duplicates**. They are the Blue and Gold halves of one split, and the course label was lost.

**Tournament week:**
- Editing a person wipes their check-ins.
- The team lead's Crew tab never shows anyone checked in.

**Everyday:**
- The main page crashes when a sign-in lapses (12 times for 4 people, Nov 27 to Dec 9).
- Many screens show "Saved" when the database refused the write.
- A dozen places date entries tomorrow after about 7 pm Eastern.
- The MDA Record Book button does nothing.

## Golden rules

1. **One source for each number.** Stock, PINs, approval and settings are changed in the database through small functions, never worked out in the browser and written back whole.
2. **Build only what's here.** Keep the app's own look and wording. No new screens beyond what a section names.
3. **Hands off:** Finance (including `app/api/budget/**`), the Mowing tab (report crashes only), the Nearmap account and key, Job Board hours/time tracking, DEACON scraping.
4. **Next.js 16:** read `AGENTS.md` and the relevant guide in `node_modules/next/dist/docs/` before changing routing, `proxy.js` or route handlers. Do not rename `proxy.js`.
5. **Database changes** go in two tracked migrations, `supabase/phase52_security_fixes.sql` (Part A) and `supabase/phase53_audit_fixes.sql` (Part B). Apply them as Supabase migrations, not pasted into the SQL editor, and commit both. New functions are `security definer`, `set search_path = ''`, with schema-qualified names, and execute is revoked from `anon` and `public`.
6. **Never delete or rewrite existing records** in a migration (spray, fert, stock, tournament). Data cleanup is listed at the end for Jock.
7. **Every save succeeds or says it failed.** Every save path either succeeds or shows an error and undoes the on-screen change. No `catch (e) { console.error(e) }` on a user save.
8. **One commit per numbered section,** with its tests passing.

---

# Part A: Security and stability

## 1. Update Next.js and the email library

1. In `package.json`, change `"next": "16.2.10"` to `"next": "16.5.1"`. Run `npm install` so `package-lock.json` updates.
2. Run `npm audit fix` (no `--force`). This should move nodemailer and the indirect packages (postcss, sharp, dompurify, nanoid, source-map-js, baseline-browser-mapping) to fixed versions.
3. Do not touch `xlsx`. It has no fix on npm.
4. Read the Next.js 16.3–16.5 upgrade notes in `node_modules/next/dist/docs/`. Fix anything they flag in `proxy.js`, `next.config.mjs` or the route handlers.
5. Bump the service worker cache in `public/sw.js` (`grounds-v18` → `grounds-v19`).

If the build fails on 16.5.1, stop and report the error. Don't pin a different version without saying why.

## 2. Fix the sign-in crash

**Seen:** Vercel runtime errors, `TypeError: Cannot read properties of null (reading 'role')` in `components/SprayApp.jsx`, route `/[[...slug]]`.

**Cause:** `app/[[...slug]]/page.js` passes `getUser()` straight to `<SprayApp user={user}>`. When the session has lapsed, `getUser()` returns `null`.

**Fix:**
1. In `app/[[...slug]]/page.js`, if `getUser()` returns `null`, call `redirect('/login')` from `next/navigation` before rendering.
2. Do the same on any other server page that passes `getUser()` into a component that reads `.role`: `app/board`, `app/command`, `app/data` (keyless), `app/inventory`, `app/part`, `app/rig`, `app/routes`, `app/tv`. Leave the public pages alone: `/me/<token>`, `/handbook`, `/volunteer-signup`, `/shift-board` and the keyed `/data?k=`. For `/tv`, `/part`, `/rig` and `/inventory`, the key-based view must still work signed out (see section 14).

## 3. Login checks inside the server routes

1. Add `lib/requireUser.js` exporting `requireUser({ roles })`.
   - It calls `getUser()`.
   - No user: return `Response.json({ error: 'Sign in required' }, { status: 401 })`.
   - Role not in `roles`: return `Response.json({ error: 'Not allowed for your role' }, { status: 403 })`.
   - Otherwise return `{ user }`.
2. Call it at the top of each handler, before reading the body:

| Route | Who may call it |
|---|---|
| `/api/analyze-label`, `/api/enrich-products`, `/api/find-docs`, `/api/turf-advice`, `/api/send-report` | assistant, superintendent, director |
| `/api/translate` | any signed-in user |
| `/api/turf-brief` | see below |

3. Confirm each route is only called from screens those roles can open. `translate` is used by `lib/translate.js` (CrewBoard, `app/me/page.js`). If a signed-out page relies on it, say so and keep that path working.
4. **`/api/turf-brief`:** check whether any screen still calls it (`TurfBrief.jsx` is mounted at `SprayApp.jsx:8792`).
   - If nothing calls it, delete the route.
   - If something does, guard it as a manager route and cut its cost: `maxRetries: 0`, a `timeout`, at most 3 `pause_turn` loops, one call per user per 10 minutes, and a schema check on the reply.
   - Give `/api/turf-advice` the same caps. Its UI is commented out but kept for later (`SprayApp.jsx:9486`).
5. Don't change the routes that already check a key or token: `/api/crew`, `/api/readings`, `/api/part`, `/api/portal-*`, `/api/tournament-public`, `/api/tournament-weather`, `/api/outbox-worker`, `/api/license-check`, `/api/users`, `/api/course-*`, `/api/budget/**`.

## 4. Spray approval checked on the server

### 4a. PINs stored safely

1. New table `public.director_pin_hashes (director_name text primary key, pin_hash text not null, updated_at timestamptz default now())`, with RLS on and **no** policies.
2. In the migration, copy each PIN from `app_settings.director_pins` into it as `extensions.crypt(pin, extensions.gen_salt('bf'))`. Today that's one, for Pete Wendt. Then set `app_settings.director_pins = '{}'`.
3. New function `public.set_director_pin(p_director text, p_pin text)`.
   - Only a `profiles.role = 'director'` caller may use it.
   - `p_director` must be in `app_settings.directors`, and `p_pin` must be 4–8 digits.
   - It upserts the hash.
4. New function `public.director_pin_status()` returns the names with a PIN set, never the PIN.
5. Grant execute on both to `authenticated`.

### 4b. Approving through one function

New function `public.approve_spray_sheet(p_sheet_id uuid, p_director text, p_pin text, p_signature text)`:

- The caller's role must be `director`.
- The sheet must exist and not already be `approved`.
- `p_director` must be in `app_settings.directors`.
- A PIN must be set for `p_director`, else the error is "Set an approval PIN in Settings → People first." `p_pin` must match it.
- **Wrong tries:** log failures in `public.pin_attempts (director_name, sheet_id, at)`, with RLS on and no policies. After 5 wrong PINs for that director in 15 minutes, refuse with "Too many wrong PINs. Try again in 15 minutes."
- On success, first call `set_config('app.spray_approve','on',true)`. Then in one statement set `status = 'approved'`, `director_sig = p_director`, `director_date = now()` and `data = data || jsonb_build_object('directorSignature', p_signature)`.
- Error texts match today's wording where one exists, e.g. "That PIN doesn't match — try again."

### 4c. Guard on spray sheet changes

Add a `before update` trigger on `public.spray_sheets`:

1. **Only the function approves.** If `NEW.status = 'approved'`, `OLD.status` isn't, and `current_setting('app.spray_approve', true)` isn't `'on'`, raise "Approve through the Approve button."
2. **Crew can only log the spray.** If `OLD.status = 'approved'` and the caller isn't a spray manager (section 11):
   - These columns must not change: `sheet_type`, `spray_date`, `area`, `operator`, `status`, `director_sig`, `director_date`, `created_by`.
   - Only these keys in `data` may change: `completed`, `completedAt`, `completedBy`, `weather`, `tankChecks`, `applicatorSignature`, `applicatorPesticideLicense`, `applicatorFertilizerLicense`, `stockDeducted`, `stockDeductions`, `partialGallons`, `partialStockDeducted`, `tanks`, `tanksManual`.
   - Check the list against every crew action (`onLogSpray`, `onAssignRig`, `settleStockForSheet`, tank changes). If one needs another key, add it and say why in the commit.
3. **Edits after approval go back for approval.** If a manager changes `products`, `targets`, `instructions`, `ppe`, `spray_date`, `area`, `sheet_type`, `course`, `sqft`, `galTank`, `waterRate`, `nozzle` or `psi` on an approved sheet that isn't `completed`:
   - Set `status = 'pending'`.
   - Clear `director_sig`, `director_date` and `data.directorSignature`.
   - On a completed sheet those changes are refused with "This spray is logged as done. Reopen it first."

### 4d. App changes

1. `SheetViewer` → `doApprove`: remove the browser PIN compare and call a new `db.approveSheet(sheetId, director, pin, signature)` (`supabase.rpc('approve_spray_sheet', …)`). Show its error in the existing PIN error spot.
2. `SprayApp` → `approveSheet`: use the returned row instead of `saveSheet(updated)`.
3. Remove `directorPins` from client state, `fetchSettings` and `saveSettings` (`lib/db.js` ~1125, 1155, 1173), and from `/api/crew`.
4. Settings → People → `DirectorsEditor`: show "PIN set" or "No PIN yet" from `director_pin_status()`. Keep the PIN box, saving through `set_director_pin` when the field loses focus (not on every keystroke). A non-director sees the status line only.

## 5. Product stock changed safely

1. New function `public.adjust_product_stock(p_name text, p_delta numeric)`, granted to `authenticated`.
