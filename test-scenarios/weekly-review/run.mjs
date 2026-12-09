// Replays the Weekly Review session against an MCP server over stdio.
//   node run.mjs --check                 validate calls against the tool schemas only
//   node run.mjs --i-am-on-a-disposable-database [--server PATH] [--repeat-reads N]
// Run on the day the fixture was seeded.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { writeFileSync, unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

process.env.TZ = 'America/Los_Angeles';
const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, fallback) => argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback;
const checkOnly = argv.includes('--check');
const serverPath = resolve(opt('--server', join(here, '../../dist/server.js')));
const repeatReads = Number(opt('--repeat-reads', 1));
const SENTINEL = 'synthetic-weekly-review-fixture';

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const at = (n, time) => `${day(n)}T${time}`;
const CALENDARS = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta'].map(n => n + ' calendar');
const DAILY = { method: 'fixed', unit: 'day', anchor: 'due', catchUp: true };

const q = args => ['query_omnifocus', args];
const edit = args => ['edit_item', { itemType: 'task', ...args }];
const PART_A_PARALLEL = [
  q({ entity: 'tasks', filters: { taskName: 'check' } }),
  q({ entity: 'tasks', filters: { completedWithin: 2 }, includeCompleted: true }),
  q({ entity: 'projects', filters: { reviewDue: true } }),
];
const A2 = q({ entity: 'tasks', filters: { projectName: 'Maintenance' }, includeCompleted: true, limit: 300,
  fields: ['id', 'name', 'taskStatus', 'parentId', 'deferDate', 'dueDate', 'note'] });
const A3 = q({ entity: 'tasks', filters: { projectName: 'Maintenance', hasNote: true }, includeCompleted: true });
const A4a = q({ entity: 'tasks', filters: { inbox: true }, summary: true });
const A4b = q({ entity: 'projects', filters: { reviewDue: true }, summary: true });
const A5 = q({ entity: 'tasks', filters: { inbox: true }, fields: ['id', 'name', 'deferDate', 'dueDate', 'creationDate'] });

// Every call shape, with placeholder ids, for --check.
const SHAPES = [...PART_A_PARALLEL, A2, A3, A4a, A4b, A5,
  edit({ id: 'x', newStatus: 'completed' }), ['add_omnifocus_task', { name: 'x' }],
  edit({ id: 'x', itemType: 'project', newProjectStatus: 'active' }),
  edit({ id: 'x', newProjectName: 'x', newNote: 'x' }),
  edit({ id: 'x', newDueDate: 'x', newDeferDate: 'x', newRepeat: DAILY }),
  edit({ id: 'x', newName: 'x' }), edit({ id: 'x', newStatus: 'dropped' })];

const client = new Client({ name: 'weekly-review-test', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [serverPath], env: { ...process.env }, stderr: 'ignore' }));

const { tools } = await client.listTools();
const problems = [];
for (const [tool, args] of SHAPES) {
  const schema = tools.find(t => t.name === tool)?.inputSchema;
  if (!schema) { problems.push(`no tool ${tool}`); continue; }
  const walk = (value, s, path) => {
    const props = s?.properties ?? s?.anyOf?.find(o => o.properties)?.properties;
    if (!props || typeof value !== 'object' || Array.isArray(value)) return;
    for (const [k, v] of Object.entries(value)) {
      if (!props[k]) problems.push(`${tool}: unknown argument ${path}${k}`);
      else walk(v, props[k], `${path}${k}.`);
    }
  };
  walk(args, schema, '');
}
if (checkOnly || problems.length) {
  console.log(problems.length ? problems.join('\n') : `ok: ${SHAPES.length} call shapes match the server's schemas`);
  await client.close();
  process.exit(problems.length ? 1 : 0);
}
if (!argv.includes('--i-am-on-a-disposable-database')) {
  console.log('Not running: pass --i-am-on-a-disposable-database.');
  await client.close();
  process.exit(2);
}

// Verification reads go straight to OmniFocus, outside the server under test.
const { executeOmniFocusScript } = await import(join(here, '../../dist/utils/scriptExecution.js'));
async function omni(source) {
  const file = join(tmpdir(), `weekly-review-${process.pid}.js`);
  writeFileSync(file, source);
  try { return await executeOmniFocusScript(file); } finally { unlinkSync(file); }
}
const guard = await omni(`JSON.stringify({ fixture: flattenedTags.some(t => t.name === "${SENTINEL}") })`);
if (guard.fixture !== true) {
  console.log('Not running: this database lacks the fixture tag. Nothing was changed.');
  await client.close();
  process.exit(2);
}

const log = [];
const results = [];
async function call(step, [tool, args]) {
  const started = Date.now();
  let text = '', error = null;
  try {
    const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 900_000 });
    text = r.content.map(c => c.text ?? '').join('\n');
    if (r.isError) error = text;
  } catch (e) { error = e.message; }
  log.push({ step, tool, args, started: new Date(started).toISOString(), ms: Date.now() - started, bytes: text.length, error });
  console.log(step.padEnd(6), tool.padEnd(20), `${Date.now() - started} ms`.padStart(10), error ? `ERROR ${error.slice(0, 200)}` : 'ok');
  return { text, error, incomplete: text.includes('Incomplete:') };
}
const record = (step, pass, detail = '') => results.push({ step, pass, detail });
const ok = r => !r.error && !r.incomplete;

const rows = text => text.split('\n').flatMap(line => {
  const m = line.match(/^(?:• |P: )(?:🚩 )?(.*?) \[([A-Za-z0-9_.-]+)\]/);
  return m ? [{ name: m[1], id: m[2], line }] : [];
});
const count = r => Number(r.text.match(/Found (?:at least )?(\d+)/)?.[1] ?? NaN);
const known = [];
const remember = r => { known.push(...rows(r.text)); return r; };
const isOpen = row => !/#completed|#dropped/.test(row.line);

/** Ids of open items with this name, looking them up if no earlier read gave them. */
async function ids(name, entity = 'tasks') {
  const match = () => [...new Map(known.filter(r => r.name === name && isOpen(r)).map(r => [r.id, r])).keys()];
  if (!match().length) {
    remember(await call('lookup', q(entity === 'tasks'
      ? { entity, filters: { taskName: name }, fields: ['id', 'name', 'taskStatus'] }
      : { entity, fields: ['id', 'name'] })));
  }
  return match();
}
async function write(step, args) {
  if (args[1].id === undefined && args[0] === 'edit_item') {
    log.push({ step, tool: args[0], args: args[1], error: 'target id not found', ms: 0 });
    return { error: 'target id not found', text: '' };
  }
  return call(step, args);
}
const stepPass = (step, results_) => record(step, results_.every(ok), results_.find(r => r.error)?.error ?? 'calls succeeded');

for (let pass = 1; pass <= repeatReads; pass++) {
  const tag = repeatReads > 1 ? `#${pass}` : '';
  const a1 = await Promise.all(PART_A_PARALLEL.map((c, i) => call(`A1.${i + 1}${tag}`, c)));
  a1.forEach(remember);
  record('A1' + tag, a1.every(ok), `${a1.filter(ok).length}/3 succeeded`);
  const a2 = remember(await call('A2' + tag, A2));
  const names = rows(a2.text).filter(r => r.name !== 'Maintenance');
  record('A2' + tag, ok(a2) && names.length === 227 && a2.text.includes('[parent: '), `${names.length} tasks`);
  const a3 = await call('A3' + tag, A3);
  const noted = rows(a3.text).length, ends = a3.text.split('END-OF-NOTE').length - 1;
  record('A3' + tag, ok(a3) && noted > 0 && noted === ends, `${ends}/${noted} notes complete`);
  const a4a = await call('A4a' + tag, A4a), a4b = await call('A4b' + tag, A4b);
  record('A4' + tag, ok(a4a) && ok(a4b) && count(a4a) === 55 && count(a4b) === 201, `inbox ${count(a4a)}, review ${count(a4b)}`);
  const a5 = remember(await call('A5' + tag, A5));
  record('A5' + tag, ok(a5) && rows(a5.text).length === 55, `${rows(a5.text).length} tasks`);
}

// Part B: one call at a time, no pauses. State is verified once, at the end.
const one = async name => (await ids(name))[0];
const state = {};
stepPass('B1', [
  await write('B1', edit({ id: state.inboxTask = await one('Process file inbox'), newStatus: 'completed' })),
  await write('B1', edit({ id: state.sweep = await one('Mind sweep'), newStatus: 'completed' }))]);
const b2 = await call('B2', ['add_omnifocus_task', { name: 'Request source documents' }]);
stepPass('B2', [b2]);
const records = (await ids('Records Request', 'projects'))[0];
const request = await one('Request source documents');
stepPass('B3', [
  await write('B3', edit({ id: records, itemType: 'project', newProjectStatus: 'active' })),
  await write('B3', edit({ id: request, newProjectName: 'Records Request', newNote: 'Ask for statements.' }))]);
const b4 = await call('B4', q({ entity: 'tasks', filters: { taskName: 'Maker drop' }, includeCompleted: true, fields: ['id', 'name', 'taskStatus', 'deferDate', 'dueDate'] }));
const wrong = rows(b4.text).find(r => isOpen(r) && r.line.includes(`[defer: ${day(3)}]`) && r.line.includes(`[due: ${day(0)}]`));
record('B4', ok(b4) && !!wrong, wrong ? 'wrong date visible' : 'wrong date not found');
stepPass('B5', [await write('B5', edit({ id: state.maker = wrong?.id, newDueDate: at(3, '23:59:00') }))]);
const b6 = await call('B6', q({ entity: 'tasks', filters: { taskName: 'Daily game' }, includeCompleted: true, fields: ['id', 'name', 'taskStatus', 'repetitionRule', 'deferDate', 'dueDate'] }));
record('B6', ok(b6) && b6.text.includes('UNTIL=') && rows(b6.text).length === 2, `${rows(b6.text).length} instances`);

const take = async (name, n) => { const all = await ids(name); return Array.from({ length: n }, (_, i) => ({ name, id: all[i] })); };
const widgets = [...Array(6)].map((_, i) => `CI failed: widget (c${i + 1})`).concat('Release notice: widget');
const drops = [];
for (const name of widgets) drops.push(...await take(name, 1));
for (const [pr, n] of [[14, 1], [16, 1], [17, 1], [12, 2], [20, 1]]) drops.push(...await take(`PR #${pr} update`, n));
const keepers = [];
for (const pr of [12, 18, 19, 20, 21]) {
  const name = `PR #${pr} update`;
  const dropped = new Set(drops.map(d => d.id));
  keepers.push({ pr, id: (await ids(name)).find(id => !dropped.has(id)) });
}
const loan = await one('Loan due notice');
state.drops = drops.map(d => d.id);
state.keepers = keepers.map(k => k.id);

const b7 = [];
for (const d of drops) b7.push(await write('B7', edit({ id: d.id, newStatus: 'dropped' })));
stepPass('B7', b7);
const b8 = [];
for (const k of keepers) b8.push(await write('B8', edit({ id: k.id, newName: `Review PR #${k.pr}` })));
stepPass('B8', b8);
stepPass('B9', [
  await write('B9', edit({ id: state.loan = loan, newName: 'Renew loan' })),
  await write('B9', edit({ id: loan, newStatus: 'completed' }))]);
const b10 = remember(await call('B10', q({ entity: 'tasks', filters: { inbox: true, taskName: 'calendar' }, fields: ['id', 'name', 'taskStatus'] })));
record('B10', ok(b10) && rows(b10.text).length === 7, `${rows(b10.text).length} returned`);
state.calendars = [];
for (const name of CALENDARS) state.calendars.push(await one(name));
const b11 = [];
for (const id of state.calendars) {
  b11.push(await write('B11', edit({ id, newDeferDate: at(0, '00:00:00'), newDueDate: at(0, '23:59:00'), newRepeat: DAILY })));
}
stepPass('B11', b11);
stepPass('B12', [await write('B12', edit({ id: state.calendars[0], newStatus: 'completed' }))]);
const b13 = [];
for (const k of keepers) b13.push(await write('B13', edit({ id: k.id, newProjectName: 'Infra/Miscellaneous' })));
stepPass('B13', b13);

// Part C
const spare = await one('Inbox filler 1'), spare2 = await one('Inbox filler 2');
const c1 = await write('C1', edit({ id: spare, newDueDate: at(0, '17:00:00'), newRepeat: { ...DAILY, until: day(11) } }));
const c2 = await call('C2', q({ entity: 'tasks', filters: { taskName: 'Daily door' }, fields: ['id', 'name', 'deferDate', 'dueDate'] }));
record('C2', ok(c2) && /\d{2}:\d{2}/.test(c2.text), /\d{2}:\d{2}/.test(c2.text) ? 'time shown' : 'dates only');
const c3 = await write('C3', edit({ id: spare2, newDueDate: day(5) }));

// One snapshot of everything written, taken after the sequence.
const snapshot = await omni(`(() => {
  const iso = d => d ? d.toLocaleDateString('en-CA') + ' ' + d.toTimeString().slice(0, 5) : null;
  return JSON.stringify({ tasks: Array.from(flattenedTasks)
    .filter(t => !t.name.startsWith('Archived ') && !t.name.startsWith('Old maintenance'))
    .map(t => ({ id: t.id.primaryKey, name: t.name, note: t.note, done: t.taskStatus === Task.Status.Completed,
      dropped: t.taskStatus === Task.Status.Dropped, project: t.containingProject ? t.containingProject.name : null,
      due: iso(t.dueDate), defer: iso(t.deferDate), rule: t.repetitionRule ? t.repetitionRule.ruleString : null,
      anchor: t.repetitionRule ? String(t.repetitionRule.anchorDateKey) : null,
      catchUp: t.repetitionRule ? t.repetitionRule.catchUpAutomatically : null })),
    records: String(flattenedProjects.byName('Records Request').status) });
})()`);
const byId = id => snapshot.tasks.find(t => t.id === id) ?? {};
const named = name => snapshot.tasks.filter(t => t.name === name);
const verify = (step, pass, detail) => record(step + ' state', pass, detail);
verify('B1', byId(state.inboxTask).done && byId(state.sweep).done);
verify('B2/B3', snapshot.records.includes('Active') && named('Request source documents').length === 1 &&
  named('Request source documents')[0].project === 'Records Request' &&
  named('Request source documents')[0].note === 'Ask for statements.');
verify('B5', byId(state.maker).due === `${day(3)} 23:59`, byId(state.maker).due);
verify('B7', state.drops.filter(id => byId(id).dropped).length === 13, `${state.drops.filter(id => byId(id).dropped).length}/13 dropped`);
verify('B8', state.keepers.every(id => byId(id).name?.startsWith('Review PR #') && byId(id).note?.startsWith('Notes for PR')));
verify('B9', byId(state.loan).name === 'Renew loan' && byId(state.loan).done && byId(state.loan).note?.endsWith('END-OF-NOTE'));
verify('B11', state.calendars.slice(1).every(id => { const t = byId(id); return t.defer === `${day(0)} 00:00` &&
  t.due === `${day(0)} 23:59` && t.rule?.includes('FREQ=DAILY') && t.anchor?.includes('DueDate') && t.catchUp === true; }));
verify('B12', named('Alpha calendar').some(t => !t.done && t.defer === `${day(1)} 00:00` && t.due === `${day(1)} 23:59`));
verify('B13', state.keepers.every(id => byId(id).project === 'Miscellaneous'));
const rule = byId(spare).rule ?? '';
record('C1', !!c1.error || rule.includes('UNTIL'), c1.error ?? (rule.includes('UNTIL') ? rule : `end date silently ignored: ${rule}`));
record('C3', !c3.error && byId(spare2).due?.startsWith(day(5)), byId(spare2).due);

// Recovery, measured without restarting anything.
const firstFailure = log.find(e => e.error);
let recovery = 'no call failed';
if (firstFailure) {
  const later = log.slice(log.indexOf(firstFailure) + 1).find(e => !e.error);
  const since = e => Math.round((Date.parse(e.started) - Date.parse(firstFailure.started)) / 1000);
  recovery = `first failure at ${firstFailure.step}; ${later?.started ? `next success ${since(later)} s later` : 'no later success'}`;
}
console.log('\n' + results.map(r => `${r.pass ? 'PASS' : 'FAIL'}  ${r.step.padEnd(12)} ${r.detail ?? ''}`).join('\n'));
console.log(recovery);
const out = join(here, `report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(out, JSON.stringify({ serverPath, results, recovery, log }, null, 2));
console.log('Full log:', out);
await client.close();
