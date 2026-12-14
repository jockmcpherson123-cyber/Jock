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
