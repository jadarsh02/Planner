# A little room — 2027 daily planner

Open **index.html** in a modern browser or publish it with GitHub Pages.
The app is one HTML file with no build step or JavaScript packages.
Without cloud configuration it remains a local-only planner.
With Supabase configured, everyone opening the deployed page shares the
same public planner with no sign-in.

## Enable shared editing on GitHub Pages

**This is intentionally a public, anonymously editable planner. Anyone can
read, change, or erase its content, including through the API. Do not put
personal, confidential, or sensitive information in it. A publishable key is
not a password. Backups and database access rules do not prevent vandalism
by authorized anonymous visitors.** Monitor project usage and quotas.

1. Create a dedicated project at https://supabase.com/dashboard. You need an
   owner account for setup; planner visitors will not need accounts. Check
   the service's current pricing, quotas, and inactive-project behavior.
2. Open the project's **SQL Editor**, paste the complete contents of
   [supabase-setup.sql](./supabase-setup.sql), and run it. The script creates
   an initially empty shared planner and two narrowly scoped public RPCs.
   Re-running it preserves existing content.
3. Find the project's HTTPS URL and **publishable API key** in its connection/
   API settings. A legacy **anon** key is also supported. Never use a secret,
   `service_role`, database password, or administrative key.
4. In **index.html**, set the two public configuration values:

   ```js
   const CLOUD_CONFIG = {
     url: "https://YOUR_PROJECT_REF.supabase.co",
     key: "YOUR_PUBLISHABLE_KEY"
   };
   ```

   Both values are visible to visitors by design. The app rejects secret keys
   and non-Supabase destinations. No authentication or Realtime configuration
   is required; updates use automatic HTTP polling.
5. Publish the changed **index.html** to the branch/folder used by GitHub
   Pages. Wait for its deployment and refresh the live page. Do not upload
   JSON backups to your public repository.
6. On the first device, export any private/local data first. When the database
   is empty, click **Publish this browser's planner** and confirm its contents
   can be public. Nothing is published automatically. If data already exists,
   the app loads it without replacing the shared version.
7. Open the same GitHub Pages URL on a second device. Add a to-do on the first
   device, wait for **Shared save complete**, then verify it appears on the
   second. Background reads run every five seconds while the page is visible;
   updates pause for edited focused text and unsubmitted task/habit names,
   not simply because an empty or unchanged field has focus.

The page reports **Local mode** until both configuration values are set.
The database setup and live two-device check must be completed by the owner;
the repository alone cannot create a Supabase account or project.

### Shared mode behavior

- To-dos, priorities, schedules, notes, muscle-group choices, habit definitions,
  and habit completions are shared. Selected dates, theme, and tracker view
  preferences stay device-local. Empty daily pages are not uploaded just
  because someone navigates to them.
- Changes debounce for 350 ms and save through an atomic revision check.
  Two overlapping saves cannot silently replace each other. Conflicts keep
  the unsaved draft, lock editing, and offer **Load latest shared planner**.
  Export JSON before discarding a draft, then reapply the desired change.
- Different-item edits also conflict if based on the same old revision:
  this implementation protects whole-planner snapshots rather than silently
  merging. Imports replace shared content only after a public-data warning
  and use the same revision checks.
- Shared editing is online-only. Network errors show read-only/offline state;
  cached pages remain readable. Unsaved drafts are preserved locally when
  storage is available. **Retry unsaved changes** uses the original revision,
  never a blind overwrite. Loading/reloading also detects recoverable drafts.
- The previous local planner is kept separately and can be downloaded with
  **Export previous local planner**. It is not automatically published.
  Clearing browser storage can erase this copy, cache, and drafts.
- The private database table cannot be edited directly by anonymous users.
  The public read/write functions expose only one planner, validate its
  structure and limits, and enforce revision checks. The maximum shared
  snapshot is 5 MB. This is consistency protection, **not private access**.
- Keep regular JSON backups. A malicious visitor can deliberately replace
  valid content or consume project resources. Use authentication instead if
  you later require trustworthy editors, per-person ownership, or privacy.

### If edits appear only after “Load latest”

That means the shared database is reachable, but automatic updates may be
waiting to protect unfinished text. Submit or clear any new to-do/habit name
and leave edited text fields, then allow five seconds for the next read.
Empty to-do fields and unchanged text fields do not block automatic updates.
Select the same planner date on both devices; selected dates are device-local.

After publishing app changes, refresh both devices so they run the same
version. If the top banner says **Local mode**, verify the deployed
`CLOUD_CONFIG` values. If it says **Save conflict** or **Offline/read-only**,
export the draft first and follow the banner's recovery actions.

## Your daily page

- Choose any date from January 1 through December 31, 2027 using the
  Monday-first month calendar; browse with previous/next month buttons.
  Filled dates mark the selected day, an outline marks today (when in 2027),
  and dots mark daily content. Browsing a month does not change the daily
  page until you click a date. Use Prev/Next day for adjacent dates.
  Today selects the current date, clamped to 2027.
- Set three priorities, plan all 24 hourly slots, add and check off to-dos,
  and jot down notes. Morning is midnight–noon, Afternoon noon–6 PM,
  and Evening 6 PM–midnight.
- Breakfast (9–10 AM), lunch (1–2 PM), and dinner (7:30–8:30 PM) appear
  as protected routine reminders every day. Schedule fields remain editable;
  reminders are not overwritten by schedule edits.
- Unfinished to-dos copy to the next calendar day when you navigate there
  with Next day or the calendar. Originals remain on their source day.
  Repeated visits do not duplicate an existing carried task, even if completed.
  Copies can be edited or completed independently. Deleting a copy makes it
  eligible to be carried again. Jumping multiple dates and navigating backward
  do not carry tasks. No tasks carry past December 31.
- Toggle the ivory/sage light theme or charcoal dark theme. No Pomodoro timer.
- Print day prints the selected day's month, daily page, and selected workout
  with compact, ink-friendly styling; navigation and workout tabs are hidden.
  The selected day's habit checklist and statistics print regardless of the
  tracker view. Long daily content may span multiple pages.

## Gym reference plans

The responsive Gym section has Chest, Back, Shoulders, Legs, Arms, and Core
tabs. Switching tabs instantly shows five exercises with sets × reps (or time
for holds), rest times, and form cues. Plans assume standard gym equipment
and are general-fitness references, not personalized training or a tracker.
Follow the warm-up and safe-effort reminders; ask a trainer about unfamiliar
movements. The selected group is saved separately for each date and included
in JSON backups. New days and older version-1 backups default to Chest.
Invalid imported muscle groups are rejected without replacing existing data.
Every group has two five-exercise plans with some shared movements and three
exercise swaps. Plans alternate by Monday-start calendar week, based on the
selected planner date: January 1–3 uses A, January 4–10 uses B, January 11–17
uses A, and so on. The plan letter and rotation week are shown on the workout
card and included when printing. Rotation is deterministic, not random, and
does not change the saved muscle-group selection.

Use Tab to reach calendar dates, arrows to move focus by a day/week, and
Home/End for the week's first/last day. Enter/Space selects the focused date.
Workout tabs support Left/Right and Home/End with automatic selection.

## Habit tracker

The Habit tracker sits between the to-do list and Quick notes. It starts with
**10k steps, 2L water, Gym, Breakfast, and Morning sun**. These are personal
checklist goals, not prescribed health targets; adjust names to suit you.

- **Daily** checks the selected planner date. **7-day** shows its Monday–Sunday
  week; **Month** shows its calendar month. Scroll the grids horizontally on
  narrow screens. View tabs support Left/Right and Home/End.
- Completion controls are locked for dates after the computer's **actual local
  date**, outside 2027, or when the habit was inactive. Past active days can
  be corrected. Before January 1, 2027, all completion controls are locked;
  planner navigation and habit setup remain available. Controls refresh at
  local midnight and when returning to the page.
- **Manage habits** adds names (up to 80 characters; 30 habits including
  archived ones). New habits start on the selected date. Initial habits
  start January 1.
- Rename by editing the name and leaving the field/pressing Tab. Stable IDs
  keep completions attached to the habit.
- Archive stops tracking **from** the selected date, excluding that date.
  Restore starts a new active period on the selected date. These changes
  must be chronological, with no overlapping periods. Old completions remain
  stored, including entries outside a subsequently shortened active period.
  Inactive dates cannot be toggled and do not enter statistics.
- Delete asks for confirmation, then permanently removes the habit and its
  completion history. Export first if you might need it back.

Statistics are **per habit**, over its entire eligible history through today,
not just the displayed grid. They stop at December 31, 2027:

- **Current streak:** consecutive completed calendar days ending today, or
  yesterday if today is active but still unfinished. After 2027 it ends on
  December 31 without a grace day.
- **Longest streak:** the best consecutive run; missing and inactive days
  break runs.
- **Completion:** completed eligible days divided by all eligible days,
  rounded to a whole percentage. Future and inactive days are excluded.
- With no eligible tracking dates, metrics show **—** rather than 0%.

Habit definitions, active periods, view preference, and completions keyed by
date then stable habit ID live in the same localStorage record as the planner.
Both tracker and header JSON buttons export/import the **whole planner**.
Older version-1 backups gain the five initial habits with no completions;
new backups preserve all habit history. Malformed habit data rejects the
entire import before replacement. Future-dated history from a backup remains
stored but is hidden from completion controls and statistics until eligible.

## Saving and backups

In local mode, edits save immediately in this browser's `localStorage`, under
`a-little-room-2027-v1`. Keep using the same browser and file location:
storage for local files varies by browser. Private browsing, clearing site
data, moving the file, or switching browsers may lose or isolate stored data.
The app reports storage failures rather than claiming edits were saved.
In shared mode this record is a device cache, not the shared source of truth.
Drafts use `a-little-room-2027-cloud-draft`; the pre-sync local copy uses
`a-little-room-2027-before-cloud`. Export backups before clearing either.

Export JSON downloads all days and settings, not just the displayed day.
Import JSON validates a version-1 backup before asking to replace **all**
current data; export first if you want to retain it. Invalid backups leave
the planner unchanged. Limits: 200 to-dos per day, 500
characters per to-do/priority, 2,000 per hourly entry, and 20,000 per note.
Unreadable stored data is protected from overwriting; Export JSON downloads
its raw recovery copy until you import a valid backup. An import that cannot
be saved stays in memory with an explicit warning; export before closing.

There are no build-time environment variables or application server.
Local mode can run offline; shared mode needs the Supabase setup above.
To publish, serve the same HTML file on any static host. Backups contain
your planner text, so store and share them carefully.

## Browser checks

Check January 1 / December 31 navigation boundaries, all 24 hours and meal
reminders, editing and reloading, duplicate-safe carry-over (including
completed copies), JSON export/import and rejected invalid files, light/dark
mode, narrow-screen layout, and print preview. Also check calendar month
boundaries, date selection across months, all six gym tabs, keyboard controls,
per-day gym selection after reloading, and importing older backups.
Also check alternating A/B weeks, habit CRUD and archive/restore history,
daily/week/month views, future locks, midnight refresh, statistics, and
whole-planner backups from both sets of buttons.
Shared-mode tests use an isolated fake database for public configuration,
cross-device content, automatic refresh, concurrent saves, offline recovery,
and explicit first publication. After deployment, perform the real two-device
test described above; the fake does not validate a live Supabase deployment.

Focused tests use Node's built-in test runner with no packages:

```powershell
node --test .\tests\planner.test.cjs
```

If Node is not on PATH, this Windows installation can use VS Code's embedded
runtime instead:

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
& 'C:\Program Files\Microsoft VS Code\Code.exe' --test '.\tests\planner.test.cjs'
```

## Release notes

- Fixed automatic cross-device updates being blocked by empty or unchanged
  focused fields, while preserving unsubmitted task and habit names.

- Added opt-in public shared editing on GitHub Pages with Supabase RPCs,
  automatic updates, offline read-only caching, revision conflicts, protected
  drafts, explicit first publication, and database setup instructions.

- Added alternating weekly workout plans and a daily/week/month habit tracker
  with editable definitions, archive/restore history, date locking, streaks,
  completion percentages, shared backups, and print-friendly daily checklists.

- Added a Monday-first monthly calendar, responsive gym reference plans,
  per-day workout selection, backward-compatible backups, and expanded
  print styling.

- Initial 2027 planner with local saving, validated JSON backups, daily
  priorities, 24-hour scheduling, meal reminders, carry-over to-dos, notes,
  light/dark themes, and print styling.
