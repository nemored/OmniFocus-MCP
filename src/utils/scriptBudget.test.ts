import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { buildJxaWrapper, scriptBudgetSource } from './scriptExecution.js';
import { _testExports } from '../tools/primitives/queryOmnifocus.js';
import { JXA_FORMAT_DATE_SOURCE } from './dateSerialization.js';

/** A clock that advances `step` ms on every reading. */
const clock = (step: number) => {
  let now = 0;
  return class extends Date {
    static now() { return (now += step); }
  };
};

const statuses = (names: string[]) => Object.fromEntries(names.map(n => [n, n]));
const Task = { Status: statuses(['Available', 'Blocked', 'Completed', 'Dropped', 'DueSoon', 'Next', 'Overdue']) };
const tasks = Array.from({ length: 100 }, (_, i) => ({
  id: { primaryKey: `t${i}` }, name: `task ${i}`, taskStatus: 'Available', tags: [], flagged: true,
}));

function run(source: string, globals: Record<string, unknown>) {
  const names = Object.keys(globals);
  return JSON.parse(new Function(...names, `return eval(${JSON.stringify(source)})`)(...names.map(n => globals[n])));
}

describe('JXA wrapper', () => {
  it('lets errors from OmniFocus fail the script', () => {
    const app = { evaluateJavascript: () => { throw new Error('AppleEvent timed out. (-1712)'); } };
    const wrapped = new Function('Application', `${buildJxaWrapper('1')}; return run;`)(() => app);
    expect(wrapped).toThrow('-1712');
  });
});

describe('query script time budget', () => {
  const query = (step: number) => run(
    `${scriptBudgetSource(1000)}\n${_testExports.generateQueryScript({ entity: 'tasks', fields: ['id'] })}`,
    {
      Date: clock(step), Task,
      Project: { Status: statuses(['Active', 'Done', 'Dropped', 'OnHold']) },
      Folder: { Status: statuses(['Active', 'Dropped']) },
      flattenedTasks: tasks, flattenedProjects: [], flattenedFolders: [],
    });

  it('returns everything when there is time', () => {
    const result = query(0);
    expect(result.items).toHaveLength(100);
    expect(result.incomplete).toBe(false);
  });

  it('returns what it has, marked incomplete, when time runs out', () => {
    const result = query(20);
    expect(result.incomplete).toBe(true);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.length).toBeLessThan(100);
  });
});

describe('flagged filter', () => {
  it('reads the status only of items that pass the flag check', () => {
    let statusReads = 0;
    const flaggedTasks = Array.from({ length: 10 }, (_, i) => ({
      id: { primaryKey: `t${i}` }, flagged: i < 2, tags: [],
      get taskStatus() { statusReads++; return 'Available'; },
    }));
    const result = run(
      `${scriptBudgetSource(1000)}\n${_testExports.generateQueryScript({ entity: 'tasks', filters: { flagged: true }, summary: true })}`,
      {
        Task,
        Project: { Status: statuses(['Active', 'Done', 'Dropped', 'OnHold']) },
        Folder: { Status: statuses(['Active', 'Dropped']) },
        flattenedTasks: flaggedTasks, flattenedProjects: [], flattenedFolders: [],
      });
    expect(result.count).toBe(2);
    expect(statusReads).toBe(4);
  });
});

describe('perspective script time budget', () => {
  const script = readFileSync(new URL('./omnifocusScripts/getPerspectiveView.js', import.meta.url), 'utf8');
  const BuiltIn = statuses(['Inbox', 'Projects', 'Tags', 'Forecast', 'Flagged', 'Review']);
  const view = (step: number, limit: number) => run(
    `${JXA_FORMAT_DATE_SOURCE}\n${scriptBudgetSource(1000)}\nconst argv = ["Flagged", "${limit}"];\n${script}`,
    { Date: clock(step), Task, Perspective: { BuiltIn, Custom: { byName: () => null } }, flattenedTasks: tasks });

  it('returns up to the limit when there is time', () => {
    const result = view(0, 10);
    expect(result.items).toHaveLength(10);
    expect(result.incomplete).toBe(false);
  });

  it('returns what it has, marked incomplete, when time runs out', () => {
    const result = view(20, 100);
    expect(result.incomplete).toBe(true);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.length).toBeLessThan(100);
  });
});

describe('tag filter and tag objects in generated query scripts', () => {
  it('matches a tag by id or by full path, and returns {id, name, path}', async () => {
    const { _testExports } = await import('../tools/primitives/queryOmnifocus.js');
    const script = _testExports.generateQueryScript({ entity: 'tasks', filters: { tags: ['abc123', 'A > B'] } });
    expect(script).toContain('t.id.primaryKey === "abc123"');
    expect(script).toContain('=== "A > B"');
    expect(_testExports.generateFieldMapping('tasks', ['tags'])).toContain('path:');
  });
});
