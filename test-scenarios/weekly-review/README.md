# Weekly Review replay

A synthetic version of a real weekly review session. All names are invented.

**Only ever run this against a disposable OmniFocus database**, such as a macOS VM
with OmniFocus not signed in to any sync account.

## Running

1. In the disposable machine, set the time zone to America/Los_Angeles and open
   OmniFocus with an empty database (delete any sample content, including tags).
2. Paste `seed.js` into Automation → Console. It refuses a non-empty database.
3. The same day: `npm ci && npm run build`, then
   `node test-scenarios/weekly-review/run.mjs --i-am-on-a-disposable-database`

Reseed from empty before each full run; Part B changes the fixture.
`--server PATH` tests another build. `--check` only compares the calls with the
server's tool schemas and sends nothing to OmniFocus.

## Adaptations from the specification

- Tool names are unchanged (`query_omnifocus`, `edit_item`, `add_omnifocus_task`).
  Moving uses `edit_item` `newProjectName`; activating a project uses `newProjectStatus`.
- TODAY is the day of seeding, not a fixed date, so `completedWithin` still matches.
  The `UNTIL` date is TODAY+11.
- 5,000 completed filler tasks are added so timings resemble a database of real size.
- A2 names its fields, because the default output has no parent ids.
- State is verified from one snapshot after the sequence, so verification reads do
  not add pauses or load between writes. Id lookups are logged as `lookup`.
- C4: `--repeat-reads 3` repeats Part A only. Repeating Part B needs a reseed.
- `Records Request` counts among the 201 projects due for review.
- The server runs directly (`dist/server.js`), not through the shared daemon.

## Tag test

`tags.mjs` checks tag ids and paths (two `Primary` tags under different parents). It creates tags and tasks, so it needs the same disposable database.
