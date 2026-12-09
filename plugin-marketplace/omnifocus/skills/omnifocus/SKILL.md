---
name: omnifocus
description: How the OmniFocus MCP server models OmniFocus (projects, tasks, tags, dates, repeats, review) and how to query and edit it without slow or ambiguous calls. Use before reading or changing OmniFocus data through the omnifocus tools.
---

# Working with OmniFocus through the MCP server

OmniFocus is slow to enumerate and its names are not unique. Plan calls around both.

## Cost: keep calls small and serial

- A query walks the database inside OmniFocus. On a large database (thousands of tasks) even a trivial query can take 10–15 seconds; there is no index.
- Make one call at a time. Parallel calls queue behind each other or fail, and a stalled OmniFocus makes the server refuse further requests for a while.
- Ask for little: `summary: true` for counts, `fields` to name only what you need, `limit` always. Add the narrowest filter you can (`projectId`, `inbox`, `status`, dates).
- A response marked incomplete hit the server's time budget. Treat its absence of matches as unknown, not as none; narrow the query and retry.
- After a failure ("not responding"), do not retry in a loop. Wait, or ask the user to check that OmniFocus is responsive.

## Structure

- **Hierarchy:** folders contain projects (and folders); projects contain tasks; tasks can contain subtasks to any depth. A project has a hidden root task: a query may return it alongside real tasks, so do not count it.
- **Inbox:** tasks outside any project. Filter with `inbox: true`; a task's `projectName` is "Inbox" there.
- **Project types:** *sequential* (only the first open child is available), *parallel* (all open children are available), *single actions* (a list of unrelated tasks, never "complete" in the usual sense). A task group can also be sequential or parallel.
- **Project status:** Active, OnHold, Completed, Dropped. On-hold projects keep their tasks but nothing in them is actionable.
- **Review:** each project has a review interval, a last-reviewed date and a next-review date. `reviewDue: true` lists projects due now; `markReviewed: true` on `edit_item` resets the clock. Reviewing is separate from completing.
- **Ids:** every item has an id. Look ids up by name first, then use ids for edits; names repeat.

## Status and availability

Task status values: Available, Next, Blocked, DueSoon, Overdue, plus completed and dropped. "Blocked" covers more than a literal block: a later task in a sequential parent, an item with a future defer date, or one inside an on-hold project is not actionable. Check status rather than inferring it from a task's own fields.

## Dates

- Three dates: *defer* (not actionable before), *due*, and *planned*. Each can be inherited: the `effective…` variants include dates from parents.
- The query text output shows dates without a time of day. If the time matters, do not assume it.
- Pass dates as ISO strings. A date with no time is interpreted in the local time zone; `""` clears a date.
- `completedWithin` and other relative filters count from the real current time.

## Repeating items

- A repeat rule has a method: *fixed* (next occurrence follows a schedule, anchored on the defer, due or planned date), *start-after-completion* or *due-after-completion*. Completing the live occurrence creates the next one; the completed copy stays behind as a past occurrence.
- The connector's repeat shape has no end-date field. If an end date matters, say so rather than implying it was set.
- A completed past occurrence looks like a duplicate but belongs to the live chain. Edits to it are refused unless `allowPastOccurrence` is set; query without completed items to find the live one.

## Tags

- Tag names are not unique: the same leaf name can appear under several parents. `tagNames` shows leaf names only and cannot tell them apart.
- Use the `tags` field, which returns `{id, name, path}` with paths like `Parent > Child > Leaf`.
- To filter or assign, pass a tag id or a full path. A bare name that matches several tags is refused. Pass paths with ` > ` between names.
- A bare name that matches no tag creates one when adding, so check spelling.
- Tags can be on hold or hierarchical; a task under an on-hold tag may not be actionable.

## Editing

- Moving: `newProjectName` accepts a project name or a folder path (`Work/My Project`); an empty string or "inbox" sends the task to the inbox.
- Dropping and completing are different: dropped means abandoned, completed means done. Both remove a task from active lists.
- A write that changes many items should be done as separate serial calls, and its effects verified with one read afterwards rather than a read per write.
- Notes can be long and contain markup-like text; query notes only when needed (`hasNote`, or request the `note` field).

## Not covered here

Perspectives, attachments, and Pro-only features (custom perspectives' rules, plug-in links such as dependencies) have partial or no support; check the tool list before promising anything.
