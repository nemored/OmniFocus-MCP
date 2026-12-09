// Tag ambiguity test. Creates tags and tasks, so run it ONLY in the disposable
// fixture database (seed.js tag present). node tags.mjs --i-am-on-a-disposable-database
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
const here = dirname(fileURLToPath(import.meta.url));
if (!process.argv.includes('--i-am-on-a-disposable-database')) { console.log('Not running: pass --i-am-on-a-disposable-database.'); process.exit(2); }
const client = new Client({ name: 'tag-test', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [resolve(here, '../../dist/server.js')], stderr: 'ignore' }));
const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { text: r.content.map(c => c.text ?? '').join('\n'), error: !!r.isError }; };
const guard = await call('list_tags', {});
if (!guard.text.includes('synthetic-weekly-review-fixture')) { console.log('Not running: fixture tag missing.'); process.exit(2); }
const results = [];
const check = (name, pass, detail = '') => { results.push(pass); console.log(pass ? 'PASS' : 'FAIL', name, detail.slice(0, 200)); };
const ids = text => Object.fromEntries([...text.matchAll(/\*\*(.+?)\*\*.*?\(id: (\S+?)\)/g)].map(m => [m[1], m[2]]));

await call('create_tag', { name: 'Test Device A' }); await call('create_tag', { name: 'Test Device B' });
await call('create_tag', { name: 'Primary', parentTagName: 'Test Device A' });
await call('create_tag', { name: 'Primary', parentTagName: 'Test Device B' });
await call('add_omnifocus_task', { name: 'Tag task A', tags: ['Test Device A > Primary'] });
await call('add_omnifocus_task', { name: 'Tag task B', tags: ['Test Device B > Primary'] });
const refused = await call('add_omnifocus_task', { name: 'Tag task bare', tags: ['Primary'] });
check('bare "Primary" refused on add', /ambiguous/i.test(refused.text), refused.text);
const bare = await call('query_omnifocus', { entity: 'tasks', filters: { taskName: 'Tag task bare' }, fields: ['id'] });
check('refused add created no task', !/Tag task bare/.test(bare.text), bare.text);
for (const [t, path] of [['A', 'Test Device A > Primary'], ['B', 'Test Device B > Primary']]) {
  const r = await call('query_omnifocus', { entity: 'tasks', filters: { taskName: `Tag task ${t}` }, fields: ['id', 'name', 'tags'] });
  check(`task ${t} reads back its device path`, r.text.includes(path), r.text);
}
const byPath = await call('query_omnifocus', { entity: 'tasks', filters: { tags: ['Test Device A > Primary'] }, fields: ['name'] });
check('path filter returns only task A', byPath.text.includes('Tag task A') && !byPath.text.includes('Tag task B'), byPath.text);
const tagList = ids((await call('list_tags', {})).text);
const aId = (await call('query_omnifocus', { entity: 'tasks', filters: { taskName: 'Tag task A' }, fields: ['tags'] })).text.match(/Test Device A > Primary \[(\w+)\]/)?.[1];
const byId = await call('query_omnifocus', { entity: 'tasks', filters: { tags: [aId] }, fields: ['name'] });
check('id filter returns only task A', !!aId && byId.text.includes('Tag task A') && !byId.text.includes('Tag task B'), byId.text);
const t = (await call('query_omnifocus', { entity: 'tasks', filters: { taskName: 'Tag task B' }, fields: ['id'] })).text.match(/\[(\w+)\]/)?.[1];
const edited = await call('edit_item', { id: t, itemType: 'task', addTags: ['Test Device A > Primary'] });
const after = await call('query_omnifocus', { entity: 'tasks', filters: { taskName: 'Tag task B' }, fields: ['tags'] });
check('add by path', !edited.error && after.text.includes('Test Device A > Primary') && after.text.includes('Test Device B > Primary'), after.text);
const edited2 = await call('edit_item', { id: t, itemType: 'task', addTags: ['Primary'] });
check('bare "Primary" refused on edit', /ambiguous/i.test(edited2.text), edited2.text);
const edited3 = await call('edit_item', { id: t, itemType: 'task', replaceTags: ['Test Device A > Primary', 'Primary'] });
const after3 = await call('query_omnifocus', { entity: 'tasks', filters: { taskName: 'Tag task B' }, fields: ['tags'] });
check('refused replace changed nothing', /ambiguous/i.test(edited3.text) && after3.text.includes('Test Device B > Primary'), after3.text);
console.log(results.every(Boolean) ? 'ALL PASS' : 'FAILURES');
await client.close();
