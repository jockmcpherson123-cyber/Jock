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
   - In one statement it runs `data = jsonb_set(data,'{stock}', to_jsonb(round(coalesce((data->>'stock')::numeric,0) + p_delta, 2)))` where `name = p_name`.
   - It returns the new stock, or null for a missing product.
2. Drop the policy "product stock updatable by field crew". Keep "products writable by managers".
3. `deductStock` calls `adjust_product_stock(name, -used)` for each product, then reloads products. A reversal passes a positive amount. Unit conversion is in section 8.
4. Negative stock is still allowed and shows as it does now.

---

# Part B: Audit fixes

Bump `public/sw.js` again (`grounds-v19` → `grounds-v20`) in the last commit of Part B.

## 6. Spray amounts: one tank count everywhere

**Bug:**
- The editor uses `effTanks` (the typed count, else `area.tanks`). These places count tanks only when `tanksManual` is true, so otherwise they use 1 tank:
  - the viewer (`SprayApp.jsx:4467`)
  - the printed record (`sheetPrint.js:31`)
  - `lib/calc.js:144 sheetBreakdown`
  - `lib/mix.js:18`
  - `lib/sheetHelpers.js:35 sheetDeductions`
  - `chemInventory.jsx:1749`
- `area.sqft` is the area **one tank** covers.

**Fix:**
- **Tank count:** add `effectiveTanks(sheet, area)` in `lib/calc.js`: `Number(sheet.tanks) > 0 ? Number(sheet.tanks) : (Number(area.tanks) || 1)`. Use it in every place above, the editor, and `programForecastByMonth` (`calc.js:940`, which prices one tank today).
- **Per-M figures** (`calc.js:326`, `reports.jsx:411`, CostReport $/M): divide by `sqft × tanks`.
- **Missing tanks:** at `calc.js:241, 296, 538`, use `(Number(tanks) || 1)` so a missing `tanks` doesn't make the N-P-K report NaN.
- **Rounding:** total = `rate × sq ft per tank × tanks`, unrounded. Round only for display (oz whole, gal/lbs 0.1). Today each tank is rounded then multiplied (Greens 0.125 oz/M on 20,000 sq ft shows 3 oz per tank instead of 2.5).
- **Basis parsing** (`calc.js:86-87`):
  - Detect per-M with `/\/\s*M\b/i`.
  - Return `null`, without throwing, when the basis is missing or unknown, or the rate isn't above 0. A negative rate adds stock today.
- **`buildProgramSheet`** (`SprayApp.jsx:2207, 2219`):
  - Keep the plan's unit when converting to per acre (`basis.replace('/ M','/ A')`).
  - Fall back to `rateOzA` with an `/ A` basis when `rateOzM` is blank.

## 7. Save the whole sheet

- **Missing fields:** `lib/db.js sheetToRow` (240–270) and `rowToSheet` (190–238) drop `course`, `sqft`, `galTank`, `waterRate`, `nozzle`, `psi` and `_sourceAppIds`. Add them all.
- **Water rate:** when `sheet.sqft` is set, work the water rate from it (`calc.js:123`, `sheetHelpers.js:75`). Today Rough at 320,000 sq ft per tank × 7.5 tanks mixes 4,950 oz of Daconil where Early Order ordered 5,280.
- **Course label:** show the course (Blue / Gold) on the sheet card, viewer and printout.
- **Program split** (`SprayApp.jsx:2258, 2374, 3292`):
  - Call `markApplicationsLinked` right after both halves save, so the planned spray leaves "From the Program".
  - Disable the Create button while it runs. A double tap makes two more pending sheets today.

## 8. Stock

- **Dry-product units:** in `deductStock` (`SprayApp.jsx:2080`), `addDelivery` (1900) and `chemInventory.jsx:1729, 1750`, use `ozToStockUnit(total, prod)` when the sheet unit is `oz`, else `convertUnits`.
  - Today 517 oz of a product stocked in lbs would come off as 517 lbs instead of 32.3.
  - All 144 products are in oz now, so nothing is wrong yet.
- **Short-stock check** (`lib/mix.js:33`, `SprayApp.jsx:4824`):
  - Convert stock to the sheet's unit before comparing. 50 gal of Daconil against a 4,950 oz need is flagged short today.
  - Remove the `prod.stockUnit` read (`mix.js:40`). That field doesn't exist.
- **Record what was deducted:** save `stockDeductions: [{product, amount, unit}]` on the sheet, and reverse exactly that on reopen or delete. Don't recompute it (`SprayApp.jsx:1847, 2111`).
- **Order of steps:**
  - Set `stockDeducted: true` only after `adjust_product_stock` succeeds.
  - On delete, reverse stock only after the delete succeeds (`commitDelete`, 1843).
- **Double tap:** add a busy flag to "Mark as sprayed" (5108) and Inventory Count Apply.
- **Errors:** `saveProduct`/`upsertProduct` throw. `addDelivery`, `receiveStockDelivery`, `deleteStockDelivery`, `adjustStock` and Inventory Count Apply show which products failed.
- **Mix water** (4493): subtract only liquid products (`isDryProduct`).

## 9. Spray sheet record

- **Several iPads at once** (`SprayApp.jsx:4518-4559`):
  - Add `public.patch_spray_sheet(p_id uuid, p_patch jsonb)`, which does `data = data || p_patch`. It is subject to the section 4c trigger.
  - Tank ticks send only `{tankChecks: {...}}`, merged per key. Weather sends only weather.
  - On receive, merge rather than replace, and never overwrite weather someone is typing.
- **Editor saves** (3985, 2040): save only editor-owned fields through `patch_spray_sheet`, so a manager's save can't wipe crew ticks, signature or weather.
- **Applicator signature** (4455, 4571, 5102):
  - Clear it on Reopen and when "Sprayed by" changes.
  - Save exactly what was drawn, with no fallback to the old one.
- **Expired license** (5078, 4572): block sign-off with a clear message when the applicator's `pesticideExp` is past.
- **Fert sheets:**
  - Date new sheets with `localDateISO()` (2493).
  - Give crew a Save for Applicator, Notes and Actual used, or make those fields read-only for them (2626, 2645).

## 10. Settings saves

- **Merge on the server:** add `public.patch_course_info(p_patch jsonb)` for managers, which does `course_info = course_info || p_patch`.
  - Use it for every single-key settings save: SprayApp 836, 846, 2411, 2450, 2457, 6812, 6944, 8761; GreensMap 173, 182, 772; CourseMap 1072, 1134; CommandCenter 87; IrrigationParts 79.
  - Keep whole-object saves only where a screen owns the whole object.
- **`saveSettings`** (`db.js:1161`, `SprayApp.jsx:1758`) rethrows. Callers show success only after it resolves. Fix:
  - `saveTurfCourse` (8758)
  - OM tests (10860), which shows "Logged N greens" before writing
  - scouting (8936)
  - `HomeLanding.saveEvents` (846)
- **Soil Types:** the `soil_types` column doesn't exist in the live database, so saving fails. Add `alter table app_settings add column if not exists soil_types jsonb default '[]'::jsonb;`.
- **Course setup screens** (5870, 6005):
  - Spread the existing course object, so Property Setup keeps `practiceGreens` and Course Info keeps `color`.
  - Filter on `holes > 0`, not on name.
- **Area rows** (5793-5830): label the field "Acres per tank" and show a read-only Total (acres × tanks).
- **License numbers** (6259): save on blur.
- **Users & Logins** (5506): add Finance to the role dropdown.

## 11. Who can do what (assistant role)

**The mismatch:**
- The UI treats `assistant` as a manager (`canManage`, `SprayApp.jsx:144`), but the database only lets superintendent and director write.
- An assistant's deletes "work" and then come back, and their saves fail.

**Default:**
- Add `public.is_spray_manager()` (assistant, superintendent, director). Use it in the write policies for spray_sheets, fert_sheets, products and settings, and in the section 4c trigger.
- Approval stays director-only through `approve_spray_sheet`.
- If Jock would rather assistants only view, drop `assistant` from `canManage` instead.

**Also:**
- Every delete in `db.js` adds `.select()` and treats 0 rows as an error.
- Use one `canApprove` from a shared helper. Today `SprayApp.jsx:145` (director) and `GreensToday.jsx:28` (superintendent or director) disagree. If Greens Today's approval is a different thing, rename it.

## 12. Dates in Eastern time

Add `todayET()` (YYYY-MM-DD in America/New_York) and `parseDay('YYYY-MM-DD')` (local midnight) to `lib/dates.js`, and replace:

- **UTC "today"** (`toISOString().slice(0,10)`):
  - fert sheet default (`SprayApp.jsx:2493`)
  - `Weather.jsx:146`
  - `GreensMap.jsx:205`
  - `TurfBrief.jsx:39`
  - `app/api/readings/route.js:38-40` (also reject a bad or future date)
  - the Backup Binder cutoff
- **Moisture round dates:** `String(startedAt).slice(0,10)` at `SprayApp.jsx:1340, 1435`. Format in New York time.
- **Month labels:** `new Date('YYYY-MM-01')` in `reports.jsx:279`.
- **Timestamps saved with no zone,** which Postgres reads as UTC, so a 2 pm round shows as 10 am "morning": `GreensToday.jsx:582`, `app/api/crew/route.js:236`, `WettingAgent.jsx:266`. Build a real New York instant first.

## 13. Reports and printing

- **MDA Record Book** (`sheetPrint.js:324`):
  - `areas` is an object, so use `areas[s.area]`.
  - The Size column is sq ft × tanks.
  - Remove the silent catch in `reports.jsx:63`.
- **Backup Binder** (`reports.jsx:74`): add `import * as db from '@/lib/db'`.
- **Season PDF** (`sheetPrint.js:243`):
  - Count only sprayed sheets (`sheetApplied`).
  - Pass the season's fert sheets into `aggregateNPK`.
- **Product usage** (`calc.js:651`): convert each line to oz before adding. This feeds Reorder and Deliveries Used/Left.
- **Weekly report:**
  - Print each rate with its own basis (`WeeklyReport.jsx:580`, 218).
  - Choose the program by next Monday's year (169).
- **Dashboard growth regulator** (`SprayApp.jsx:12093`): use the GDD tab's saved `gddTarget`/`gddLead`, not a fixed 360.
- **Clippings** (9435, 12139): use `clipLitres(c)`.
- **Spray budget card in Reports** (`reports.jsx:607`): hide it when the selected season isn't this year. This is not the Finance section.

## 14. Tournament and crew portal

- **Check-ins wiped:**
  - `db.js:1495 personToData` (used at 1606): start from `...p.data` and override only edited fields.
  - `lib/tournament.js:146 dayCheck`: ignore the old flat `checkedInAt` when a `checkins` map exists.
- **Lead Crew tab** (`supabase/phase51.sql:110`): read `checkins->date->'AM'->>'in'` / `'PM'` by shift, falling back to the old `->>'in'`. Ship the new `lead_bundle` in phase53.
- **Club key** (`app/api/crew/route.js:27`):
  - Return an allow-list of the fields each public view needs. Never return `sensorKey`, time off, report emails, `sprayBudget` or AI notes.
  - Add a manager "Rotate key" button in Settings that makes a new `partsKey` and warns that printed QR codes must be reprinted.
- **Portal links:**
  - Blank `outbox.body` once sent, and limit outbox reads to managers.
  - Add `portal_expires_at` (default event end + 2 days), checked in `portal_bundle`, `lead_bundle`, `mark_seen` and every portal route.
- **Volunteer sign-up** (`app/api/tournament-public/route.js`):
  - Add a hidden honeypot field, a per-IP limit (5 per hour), an email check and a body size cap.
  - New sign-ups wait as "pending" for the desk to approve before they reach the roster or get mail.
  - Give the same reply for new and duplicate emails.
  - Stop sending database error text to the browser (also `portal-seen:237`).
- **Check-in:**
  - A manual check-in after the phone reported a far location is saved as `needsReview` for the desk.
  - Write check-ins through a SQL function that updates only the check-in key.
- **Public paths** (`proxy.js:62-80`):
  - Add exact matches for `/tv`, `/routes`, `/part`, `/rig`, `/inventory`, `/api/part` and `/api/readings`. Those routes check the club key themselves.
  - Add `/api/license-check`, which is the daily Vercel cron. Like `/api/outbox-worker`, it has no session, so today the proxy likely sends it to `/login` and the license-expiry email never goes out. It must check `CRON_SECRET` itself.
  - Change `startsWith('/me')` to `pathname === '/me' || pathname.startsWith('/me/')`.
- **Email:**
  - The browser no longer calls `/api/outbox-worker`. A server route calls it with `CRON_SECRET` after queueing.
  - Re-queue rows stuck in `sending` for over 5 minutes.
- **Late flags** (`lib/tournament.js:156`): use the tournament's own shift times in New York time. An AM person isn't late for PM.
- **TV board** (`ShiftBoardTV.jsx:44`): follow the current day and half unless the URL pins one.
- **Badge codes:** add a unique index on `(tournament_id, code)` and retry on conflict.

## 15. Field data, irrigation and weather

- **Rain** (`lib/weather.js:185, 262`): keep missing days as `null`, not 0, and skip nulls when merging. Today a forecast's rain gets overwritten by an unpublished archive day and frozen at 0.
- **Crew moisture** (`FieldData.jsx:180` + `crew/route.js:242`): send `{pointId, value}` pairs.
- **`/api/readings`:**
  - Accept a CSV `values` string ("18;21;19").
  - Write moisture to `moisture_rounds`, not the settings blob.
  - Cap readings per request.
  - Make the inserts one transaction.
- **DEACON re-import** (`lib/coursemap/greens.js:226`, `db.js:162`):
  - Normalise `takenAt` to ISO UTC and round lat/lon in the duplicate key.
  - Add a unique index and upsert.
- **Paging past 1,000 rows:**
  - `coursemap/db.js:202`: moisture, newest first, ids in chunks of 100, check `error`.
  - `fetchReadingKeys`.
  - `db.js:315` clippings and `db.js:374` green speeds.
- **TurfBrief thresholds** (`TurfBrief.jsx:101-105`): count a rain day at 0.1 in or more and heat at 82 °F or more (today 2 in and 28 °F).
- **Silent saves:**
  - CourseMap 1096/1105/1111.
  - `upsertWateringDay` (`coursemap/db.js:338`).
  - IrrigationParts 264/266.
  - `ensureKey` (79) must not return a key that failed to save.
- **IrrigationParts stock** (63): +/- uses an atomic increment function.
- **StimpCam** (77): stop the camera if the sheet closed before it started.
- **`geocalib.js:82`:** multiply residuals by cos(latitude).

## 16. Database tidy-up (phase53)

- Index the 43 unindexed foreign keys the Supabase advisor lists, and drop the 27 it reports unused.
- Rewrite the 4 flagged policies to use `(select auth.uid())`.
- Revoke `execute` on `has_budget()` and `has_budget_admin()` from `anon`. Don't otherwise change the budget functions.
- Add `set search_path = ''` to the existing security definer functions, with schema-qualified names.

---

# Part C: From the first review

## 17. Repo housekeeping

- **Migrations:** only phase44 onward are tracked in Supabase, and two that ran live aren't in the repo: phase50 and `create_tournament_shift_assignments`. Pull their SQL from the live database (`supabase_migrations.schema_migrations`) into `supabase/` so the repo matches what's running.
- **Unused table:** `program_applications` (1,493 rows) isn't read by the app code. Leave it alone and note it in the README as kept for history, unless Jock says otherwise.
- **Don't add the budget seed again:** the FY2026 budget seed (`supabase/phase33_seed.sql`) and the irrigation files in `assets/course/` are meant to be private. Once Jock has made the repo private (his step), don't add new copies of these.
- **Production branch:** production deploys straight from `claude/golf-grounds-management-app-7mc00h`. Say in the final summary that Jock may want production on `main`, with the branch going to previews. Don't change the Vercel setting yourself.

---

# Part D: Clean up leftovers and tidy the code

Do this after Parts A–C are merged and deployed. Parts A–C fix behaviour; Part D should change **nothing the crew sees** except where a step says so. Each step is its own commit, and `npm run build` plus `npm test` pass after every one.

**Rule for every removal:** grep the whole repo (`grep -rna`, because `lib/db.js` contains NUL bytes) right before deleting. If anything other than what's listed here still uses it, keep it and say so in the commit. **Leave the Mowing tab files (including `MowPattern.jsx`, `lib/turfArt.js` and the `mowingRoutes` settings key) and Finance (`BudgetApp`, `lib/budget/**`) exactly as they are, even where they look unused.**

## 18. Leftovers from deleted features

### 18a. Firmness: keep it and create its table

Jock wants to keep Firmness (Dec 11). The tab is in the Data menu (`SprayApp.jsx:297`), but the `greens_firmness` table **doesn't exist in the live database**. It's defined in `supabase/phase28.sql`, which was never applied or was dropped. Because the fetch error is swallowed (`SprayApp.jsx:8719`), the tab is always empty. Firmness entered on the crew Field Data page (`app/api/crew/route.js:189`) or sent to `/api/readings` (`:132`) fails.

1. **Create the table in phase54**, with the same columns as `phase28.sql`:
   - `id uuid pk default gen_random_uuid()`
   - `area text not null`
   - `reading_date date not null`
   - `firmness numeric`
   - `unit text not null default 'Gravities'`
   - `notes text not null default ''`
   - `created_by uuid references auth.users(id) default auth.uid()`
   - `created_at timestamptz not null default now()`

   Add the index on `(area, reading_date)`, so it matches what `lib/db.js:404–430`, `/api/crew` and `/api/readings` already write.
2. **Rules:** turn RLS on.
   - Any signed-in user may read and insert.
   - Only `is_spray_manager()` (section 11) may update or delete.
   - Do **not** copy phase28's open update/delete policies.
   - The crew page and sensor feed write through the service role, so they don't need a policy.
3. **Duplicates:** add a unique index on `(area, reading_date, unit)`. Have `/api/crew` and `/api/readings` upsert on it, so a re-sent DEACON file or a second crew tap for the same green and day updates the reading instead of adding a copy. If Greens Speed has the same problem, give it the same index and upsert. Check for existing duplicates in `greens_speeds` first, and stop and report if there are any rather than deleting them.
4. **Errors:** in `SprayApp.jsx:8719`, replace `.catch(() => {})` with an error message on the tab, so a missing table or failed load is visible next time.
5. **Paging:** read with paging past 1,000 rows, like section 15 does for clippings and speeds.
6. **Fix the file:** update `supabase/phase28.sql` to match, so the repo describes the live table.
7. **Keep using the existing pieces:** the menu item, `FirmnessPage` (8591), the firmness line on the data summary (10593), the crew Field Data firmness entry, and `fetchGreensFirmness`. Wire `addGreensFirmness`, `updateGreensFirmness` and `deleteGreensFirmness` (today unused) into `FirmnessPage`, so a manager can add, fix or delete a reading by hand, the same way Greens Speed works. If Greens Speed has no hand-edit, give Firmness a simple add row and delete button only.

### 18b. Screens nobody can reach

The menu (`SprayApp.jsx:273–357`) can't reach these, though the router still renders them:

| What | Where | Do |
|---|---|---|
| GPS Coverage | `GpsCoverage.jsx` (405 lines), `sel.m === 'coverage'` at :516 | Delete |
| AI Turf Brief | `TurfBrief.jsx`, turf route `'brief'` :8790, `/api/turf-brief` | Delete all three, and the `aiBrief` settings key (18e) |
| AI Program Advice | `ProgramAdvice.jsx`, commented-out render :9485–9488, `adviceContext` :9463–9474, `/api/turf-advice` | Delete all (git history keeps it), and the `programAdvice` and `adviceInReport` keys |
| Spray Dashboard | `Dashboard` :3040 (301 lines), `homeMode` always false | Delete; the Home landing replaced it |
| Turf Dashboard | `TurfDashboard` :12092 (153 lines) | Delete |
| Turf "wetting" | route `'wetting'` :8814, a copy of Greens Map's moisture view | Delete |
| Field Data hub | `FieldDataHub` :8648 | Delete (crew use `FieldData.jsx`) |
| Turf Timeline | route `'timeline'` :8876 | Delete |
| Practices | `PracticesTab` :11777, route `'practices'` | **Keep and link it:** global search already sends "Practice" results there (:2751) and the jump does nothing today. Add "Practices" to the Data menu and to `NAV_PATHS`. |

Also delete the tab bars and `TopNav` that only show when `hideChrome` is false (`SprayApp.jsx:1636, 2336, 2677, 6841, 8766`): every module is now rendered with `hideChrome`, so those branches never show. Then remove the `hideChrome` prop.

### 18c. Dead code inside files

Delete each (all have no references today):

- **SprayApp.jsx:** `FungicideLogCard` :3478, `PgrTimingCard` :3514, `LandMiniSpark` :741, `FlowStep` :5133, `trailingAvg` :9669, `nextStatus` :6574, `idByPath` :366, and the 28 unused imports (Sparkles, UserPlus, GripVertical, Sliders, unitsAreCompatible, calcAmount, sheetBreakdown, lineAmounts, aggregateNPK, npkDiagnostics, rotationByArea, sprayHistory, daysSinceByArea, downloadCSV, productCosts, costCPMA, programForecastByMonth, eiqLoad, MICRONUTRIENTS, NUT_COLS, nutrientReport, productHasAnalysis, PRODUCT_TYPES, UNITS, guessFormulation, InfoChip, duplicateCandidates, formatDate).
- **Tournament.jsx:** `JobsTab` :2610 (~288 lines), `QrScanner` :148, `ScannerBox` :2473, and unused imports SHIRT_SIZES, byCommittee, dayLong, ClipboardList, AlertTriangle. Then remove the `jsqr` package, whose only user was `QrScanner`.
- **Other files:** AnnualProgram `groupByDate` :141, `shortName` :218, `DEFAULT_TARGETS` import; GreensMap `Placeholder` :1073; CrewBoard `cbPersonColor` :43, `surfaceKind` import; Weather `RiskCard` :833; WeeklyReport `TrendBars` :57 and the `{false && …}` "AI program read" block :532–555; WettingAgent `TakeReadings` :507; GreensToday `guessReadingMapping`, `formatNumber` imports; CommandCenter `sheetApplied` import. Leave `BudgetApp`'s `Placeholder` (Finance).
- **lib:** delete `lib/recommendations.js` (never imported). Remove these unused exports: `coursemap/heat.js` heatGrid, `defaults.js` DEFAULT_PRODUCTS, `disease.js` protectionWindow and temperatureBreakdown, `fungicides.js` diseaseIdForTarget, `pests.js` cToF, forecastWatch, gddSummary and pestStages, `pgr.js` isGrowthSuppressing, `soil.js` recommendSummary, `weather.js` skProbability, `tournament.js` dayLong, `calc.js` unitsAreCompatible, `ui.jsx` InfoChip. Keep anything a test file imports.
- **`lib/db.js`:** `addClipping` :321, `fetchSignups` :1788, `updateSignupStatus` :1797, `deleteSignup` :1802; `lib/coursemap/db.js` `fetchLatestRoundDate` :276, `fetchReadingsForRound` :287.
- **public/:** the create-next-app starters `file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`, and the unused `icon.svg`.

### 18d. Database leftovers (phase54)

Put these in `supabase/phase54_cleanup.sql`:

- Drop `checkins` (0 rows; check-ins live in `tournament_people.data.checkins`) and `tournament_signups` (0 rows; sign-ups now go to `tournament_people`). Check both are still empty in the migration itself and stop if not.
- Leave `club_secrets` (holds the Nearmap key, hands off), `forecasts`, `transfers` and `assignments` (empty but still used by code), and `program_applications` (kept for history, section 17).

### 18e. Settings keys

`course_info` holds 39 live keys. In phase54, first copy the record into a new `settings_archive (taken_at, course_info)` table, then remove the keys that only dead code uses: `aiBrief`, `programAdvice`, `adviceInReport`.

Keys the code reads but **no screen ever writes**, so they're always empty: `address`, `emergencyPhone`, `directorName`, `sensorKey`, `location`.

- `address` and `location`: read them from the `app_settings.location` column, where the address really is.
- `emergencyPhone`: it prints on the spray record (`sheetPrint.js:451`), so add it to Settings → Course Info.
- `directorName`: use the first name in the Directors list.
- `sensorKey`: show it in Settings next to the club key with the same "Rotate" button from section 14.

### 18f. Packages and env

- Add `jspdf` and `html2canvas` to `package.json`. They're imported directly (`sheetPrint.js:594, 660`, `WeeklyReport.jsx:343`) but only arrive today because `html2pdf.js` pulls them in.
- List all 19 environment variable names in `.env.example`, with no values and one comment each saying which feature uses it (it lists 2 today).

## 19. Tidy the structure

**Why it feels all over the place:**

1. **One 12,252-line file holds most of the app.** `SprayApp.jsx` is 22% of all the code and defines 114 screens and cards. When a feature is deleted, its card, route branch, imports and helpers stay behind in that file, because nothing breaks.
2. **No single home for settings or helpers.** `course_info` is a catch-all record of 39 keys, one of them a 33 KB calendar (`events`), alongside a second settings system (`clubs`, `courses`, `club_settings`). Small helpers are copied file to file: `esc` 11 times, `num` 9, `norm` 8, `money` 5, and `toISOString().slice(0,10)` 42 times in 26 files.
3. **The menu, the URL list and the router are three separate lists** that drift apart, which is how screens end up reachable by URL but not by menu.

**Plan** (move code, don't change behaviour, one area per commit):

1. **One nav file.** Move the menu (`SprayApp.jsx:273–345`), `NAV_PATHS` (:357) and the router switch into `lib/nav.js`, one entry per screen with its id, label, menu group, URL path, roles and component. The menu, URLs and global search all read from it. Add a test that every entry has a component and a path, and that no component is routed without an entry. Give the crew pages (To Spray, Records, Inventory, Documents) URLs so a refresh keeps them where they were.
2. **Split `SprayApp.jsx` by menu group** into folders, moving each component unchanged:
   - `components/home/`
   - `components/spray/` (sheets, fert, inventory, library)
   - `components/data/` (moisture, speeds, clippings, scouting, GDD, soil, practices)
   - `components/irrigation/`
   - `components/resources/`
   - `components/settings/`
   - `components/crew/`

   Target: `SprayApp.jsx` keeps only the app shell and reads `lib/nav.js`, under 1,000 lines. Then do the same for `Tournament.jsx` (40 components → `components/tournament/`) and `reports.jsx` (14 → `components/reports/`). Rename the lowercase files to match (`chemInventory` → `spray/Inventory.jsx`), and move `sheetPrint.js` (HTML builders) to `lib/print/`. Don't move `BudgetApp.jsx` or any Mowing file.
3. **Shared helpers:**
   - `lib/format.js`: `esc`, `num`, `money`, `round1`, `round2`, `fmtDate`, `monthLabel`.
   - `lib/dates.js`: `todayET`, `addDaysISO`, `daysBetween` (built on section 12).
   - Replace every copy, file by file.
   - Server-only code goes in `lib/server/`: one `supabaseAdmin()` for the 12 routes that each build their own service-role client, `clubKey.js` for the `keyOk`/settings code copied between `/api/crew` and `/api/readings`, and one shared `rowToTask`.
   - All three email paths (`lib/email.js`, `send-report`'s own copy, `license-check`'s raw fetch) use `lib/email.js`.
   - The four nearly identical `/api/course-*` routes share one handler.
4. **Split the data layer:** `lib/db.js` (2,177 lines) becomes `lib/db/spray.js`, `data.js`, `tournament.js`, `settings.js` and so on, re-exported from `lib/db/index.js` so existing `import * as db from '@/lib/db'` lines keep working. Remove the two NUL bytes at line 929 (use `'\u0000'` in the string instead) so normal search tools can read the file.
5. **Settings home:**
   - Move `events` (the calendar) into its own `events` table and `rainDaily` into a `rain_daily` table, with a one-time copy in a migration and the old keys kept until the copy is checked.
   - Add `lib/settingsKeys.js` listing every `course_info` key that's left, the screen that owns it and what it holds.
   - Settings reads and writes go only through helpers in `lib/db/settings.js` that use `patch_course_info`.
   - Leave `clubs`/`courses`/`club_settings` as they are for now. Write in `lib/settingsKeys.js` which system is used for what.
6. **Catch leftovers automatically:** add `knip` (or ESLint with `no-unused-vars` and unused-file checks) to the CI workflow from the Tests section, so the next deleted feature that leaves a file, export, import or package behind fails the check.
7. **Deleting a feature from now on:** add this checklist to `AGENTS.md`, so Claude Code does it every time. Remove the:
   - nav entry
   - component and its folder
   - its `lib/db` functions
   - its API route
   - its settings keys (via the archive step)
   - its table (only if empty, else ask)
   - its env vars
   - its packages

   Then run knip.

---

# Tests

Add `"test": "node --test"` to `package.json`, and `.github/workflows/test.yml` running `npm ci && npm test && npm run build` on push. Run database tests on a Supabase branch or local copy first.

**Live area settings:**

- Blue Fairways: 300,000 sq ft per tank, 6 tanks, 1 gal/M, 300 gal.
- Rough: 300,000 per tank, 17 tanks, 1 gal/M.

### Part A

- [ ] `npm ls next` shows 16.5.1. `npm audit --omit=dev` lists nothing high or critical except `xlsx`. `npm run build` passes, and the 5 existing tests pass.
- [ ] Signed out: `/` goes to `/login`, a crew `/me/<token>` link opens, `/data?k=<club key>` opens, and `/api/crew` with a wrong key returns 401.
- [ ] Sign in, delete the auth cookies, reload `/spray`: you land on `/login` with no error page. 7 days after deploy, Vercel shows no new "reading 'role'".
- [ ] Signed out, `POST /api/turf-advice` returns 401 (also called directly in a node test with no session). Operator: `POST /api/enrich-products` returns 403. Superintendent: Weekly Report email still sends.
- [ ] Operator: `select director_pins from app_settings` returns `{}`, and `director_pin_hashes` returns no rows.
- [ ] Director, pending Rough Apr 6, 2026 sheet with 7.5 tanks (Dimension Ultra WP, Tebuconazole 3.6F, Acelepryn Extra):
  - A wrong PIN shows "That PIN doesn't match — try again" and the sheet stays pending.
  - The right PIN approves it as Pete Wendt with today's date.
  - 5 wrong PINs, then a 6th (even correct) try, shows the 15-minute message.
- [ ] Superintendent: setting that sheet to `approved` through the API is refused with "Approve through the Approve button."
- [ ] Operator, approved Rough Nov 30, 2026 (Daconil Action):
  - Weather, tank ticks, signing and marking complete all work.
  - Changing the rate or spray date through the API is refused.
- [ ] Superintendent changes the product on approved Blue Fairways Apr 1, 2026: the sheet goes back to pending and the director fields clear.
- [ ] Settings → People shows "PIN set" for Pete Wendt and never the digits.
- [ ] Two devices mark the Blue and Gold Rough halves done within seconds: stock drops by both amounts. Operator can't change Daconil's label rate but the stock change works.

### Part B: `lib/__tests__/spray-math.test.mjs` and others

| # | Input | Expected |
|---|---|---|
| 1 | `calcAmount(2.1,'oz / M',300000)` | 630 oz per tank |
| 2 | Blue Fairways, Daconil 2.1 oz/M, `tanks` 6, `tanksManual` false → `sheetDeductions` | 3,780 oz (today 630) |
| 3 | Rough sheet, no tanks typed → `effectiveTanks` | 17 |
| 4 | `tankBreakdown(300000,1,300,7.5)` | 7 full, 150 gal partial, 8 to mix, 2,250 gal |
| 5 | Rough Sep 28, Daconil 2.2 oz/M, 7.5 tanks | 660 per tank, 330 partial, 4,950 total |
| 6 | Rough Apr 6, Dimension Ultra WP 10 oz/A, 7.5 tanks | 516.5 oz unrounded (shows 517) |
| 7 | `calcAmount(2.133,'oz / M',300000,true)` × 8 tanks | 40.0 gal |
| 8 | 517 oz into a lbs product / a kg product | 32.31 lbs / 14.66 kg |
| 9 | `mixPlan` Daconil stock 50 gal, need 4,950 oz | not short |
| 10 | Sheet override 320,000 sq ft × 7.5 tanks, 2.2 oz/M | 5,280 oz in both `planAppOz` and `sheetDeductions` |
| 11 | 4,290 oz Daconil at 320 oz / $240 per case | 13.41 cases, $3,217.50 (matches the spreadsheet); whole cases 14, $3,360 |
| 12 | `calcAmount(2,'oz/M',100000)`; `calcAmount(2,undefined,1000)`; `calcAmount(-2,'oz / M',1e5)` | 200; null; null |
| 13 | `programForecastByMonth`, Blue Fairways 2.1 oz/M × 6 tanks, $240 per 320 oz | $2,835.00 |
| 14 | `todayET()` at 2026-12-12T02:30Z | `2026-12-11` |
| 15 | `personToData` on a person with two days of check-ins, after changing shirt size | check-ins unchanged |

**Also check by hand:**
- [ ] Saving a sheet with course "Gold", nozzle and PSI, then reloading, keeps all three.
- [ ] Tapping "Mark as sprayed" twice quickly deducts once.
- [ ] A failed settings save shows an error, not "Saved".
- [ ] MDA Record Book and Backup Binder open with data, and SOPs appear in the binder.
- [ ] Soil Types saves.
- [ ] An assistant login can edit and delete a pending sheet but can't approve.
- [ ] The lead Crew tab shows an AM check-in.
- [ ] A signed-out phone opens `/tv?k=<key>`.
### Part D

- [ ] Before and after each move, the menu shows the same items in the same order for each role (compare a printed list from `lib/nav.js` with today's menu).
- [ ] Every URL in `NAV_PATHS` today still opens the same screen.
- [ ] knip (or ESLint) reports no unused files, exports or packages, apart from Mowing and Finance files listed as ignored.
- [ ] `settings_archive` holds the old `course_info` before the three keys are removed.
- [ ] Firmness: a crew member enters 142 Gravities for Blue Greens on the Field Data page, and it shows on the Firmness tab. Entering it again for the same green and day updates it instead of adding a second row.
- [ ] Firmness: POST `{"type":"firmness","area":"Blue Greens","date":"2026-12-11","value":142}` to `/api/readings?k=<key>` saves one reading. An operator login can't delete it; a superintendent can.
- [ ] Global search → a Practice result opens Practices.
- [ ] Settings → Course Info saves an emergency phone, and it prints on a spray record.

- [ ] Supabase security advisor shows no new warnings after both migrations. Re-run it and include the result in the final summary.

---

# For Jock (not code)

- **Make the GitHub repo private.** It holds the FY2026 budget by GL line and the irrigation files.
- **Turn on Leaked Password Protection** in Supabase → Authentication → Settings.
- **Set `CRON_SECRET` in Vercel** after section 14 ships.
- **Recount Daconil Action.** Stock reads −3,780 oz, which is exactly the Blue Fairways Apr 1 sheet (2.1 oz/M × 300,000 sq ft × 6 tanks). That sheet isn't marked sprayed now, so it could deduct again. Set the real number with Inventory Count.
- **Label the Rough pairs.** The two Rough sheets for Apr 6 and the two for Sep 28 are the Blue and Gold halves of one split, not duplicates. After section 7, open each pair and set the course (7.5 tanks is likely Blue, 9 Gold). Don't delete either.

# Out of scope

- Finance, Mowing tab changes (its files stay put in Part D), Nearmap, Job Board hours and DEACON scraping.
- The `xlsx` package, which has no fixed version on npm.
- New features from the first review: offline save, equipment hours/service log, spray edit history, frost delay call and tournament texts. Write those as their own specs when wanted.

## 20. New web address (added Dec 12, 2026)

Jock added congressionalcc.vercel.app as a second address for the Vercel project "jock". The old jock-beige.vercel.app keeps working. Do not change the app's name on screen.

- In Supabase Auth URL settings, set the Site URL to https://congressionalcc.vercel.app and keep https://jock-beige.vercel.app in the allowed redirect URLs, so password reset and sign-in emails link to the new address and old links still work.
- Search the code for hard-coded "jock-beige" addresses (emails, share links, crew links, cron callbacks) and switch them to the new address.
