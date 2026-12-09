// Builds the Weekly Review fixture. Paste into Automation → Console in a
// DISPOSABLE OmniFocus database. It refuses to run in a database that has data.
(() => {
  const SENTINEL = 'synthetic-weekly-review-fixture';
  const FILLER_TASKS = 5000; // completed tasks, to approach a real database's size

  const existing = flattenedTasks.length + flattenedProjects.length +
    flattenedFolders.length + flattenedTags.length;
  if (existing > 0) {
    throw new Error('Refusing to seed: this database is not empty (' + existing +
      ' items). Only ever run this in a disposable database.');
  }

  const day = (offset, h = 0, m = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    d.setHours(h, m, 0, 0);
    return d;
  };
  const rule = ics => new Task.RepetitionRule(ics, null,
    Task.RepetitionScheduleType.Regularly, Task.AnchorDateKey.DueDate, false);
  const task = (name, where, props = {}) => Object.assign(new Task(name, where), props);
  const project = (name, where, props = {}) => {
    const p = Object.assign(new Project(name, where), props);
    p.nextReviewDate = day(30);
    return p;
  };
  const longNote = label => Array.from({ length: 20 }, (_, i) =>
    `${label} line ${i + 1}: <https://example.invalid/item/${i}?a=1&b=2>`).join('\n') + '\nEND-OF-NOTE';

  new Tag(SENTINEL);

  // Maintenance: 227 tasks counting completed ones, excluding the project itself.
  const maintenance = project('Maintenance');
  const check = task('Weekly Check', maintenance.ending, { deferDate: day(0), dueDate: day(0, 23, 0) });
  for (const name of ['Process file inbox', 'Mind sweep']) task(name, check.ending);
  const sub = task('Clear surfaces', check.ending);
  task('Desk', sub.ending, { note: longNote('desk') });
  check.repetitionRule = rule('FREQ=WEEKLY');
  for (let i = 10; i >= 1; i--) check.markComplete(day(-7 * i, 12));
  let n = 0;
  while (maintenance.flattenedTasks.length < 227) {
    const t = task('Old maintenance ' + (++n), maintenance.ending, n % 40 === 0 ? { note: longNote('old') } : {});
    t.markComplete(day(-60, 12));
  }

  // 201 projects due for review, including Records Request.
  const records = project('Records Request', null, { sequential: false });
  task('Find account numbers', records.ending);
  task('Confirm mailing address', records.ending);
  records.status = Project.Status.OnHold;
  records.nextReviewDate = day(-1);
  for (let i = 1; i <= 200; i++) {
    const p = project('Review filler ' + i);
    task('Next step ' + i, p.ending);
    if (i % 2 === 0) p.status = Project.Status.OnHold;
    p.nextReviewDate = day(-1);
  }

  const infra = new Folder('Infra');
  project('Miscellaneous', infra, { containsSingletonActions: true });
  project('Network', infra);
  project('Backups', infra);

  // Inbox: 55 incomplete tasks.
  const add = (name, props) => task(name, inbox.ending, props);
  for (let i = 1; i <= 6; i++) add(`CI failed: widget (c${i})`);
  add('Release notice: widget');
  for (const pr of [12, 12, 12, 20, 20, 14, 16, 17, 18, 19, 21]) {
    add(`PR #${pr} update`, { note: `Notes for PR ${pr}` });
  }
  add('Loan due notice', { note: longNote('loan') });
  for (const name of ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta']) add(name + ' calendar');

  const door = add('Daily door', { deferDate: day(0), dueDate: day(1, 17) });
  door.repetitionRule = rule('FREQ=DAILY');

  const until = day(11);
  const stamp = [until.getFullYear(), until.getMonth() + 1, until.getDate()]
    .map(v => String(v).padStart(2, '0')).join('');
  const game = add('Daily game', { deferDate: day(0), dueDate: day(0, 23, 0) });
  game.repetitionRule = rule('FREQ=DAILY;UNTIL=' + stamp);
  game.markComplete();

  add('Maker drop', { deferDate: day(0), dueDate: day(0, 17) }).markComplete();
  add('Maker drop', { deferDate: day(3), dueDate: day(0, 17) }); // deliberately wrong
  for (let i = 4; i <= 10; i++) add('Maker drop', { deferDate: day(i), dueDate: day(i, 17) });

  const open = () => Array.from(inbox).filter(t =>
    t.taskStatus !== Task.Status.Completed && t.taskStatus !== Task.Status.Dropped).length;
  let filler = 0;
  while (open() < 55) add('Inbox filler ' + (++filler));

  const archive = project('Filler archive');
  for (let i = 1; i <= FILLER_TASKS; i++) task('Archived ' + i, archive.ending).markComplete(day(-90, 12));

  const summary = {
    inboxOpen: open(),
    maintenanceTasks: maintenance.flattenedTasks.length,
    reviewDue: Array.from(flattenedProjects).filter(p => p.nextReviewDate < new Date()).length,
    totalTasks: flattenedTasks.length,
  };
  console.log(JSON.stringify(summary));
  return JSON.stringify(summary);
})();
