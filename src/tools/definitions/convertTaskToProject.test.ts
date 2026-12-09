import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../utils/scriptExecution.js', () => ({
  executeOmniFocusScript: vi.fn(),
}));

import { executeOmniFocusScript } from '../../utils/scriptExecution.js';
import { handler } from './convertTaskToProject.js';

const extra = {} as any;
const textOf = (r: any) => r.content[0].text;

beforeEach(() => vi.clearAllMocks());

describe('convert_task_to_project', () => {
  it('requires id or name without touching OmniFocus', async () => {
    const r = await handler({} as any, extra);
    expect(r.isError).toBe(true);
    expect(executeOmniFocusScript).not.toHaveBeenCalled();
  });

  it('passes id and folder as argv and echoes the new project id', async () => {
    vi.mocked(executeOmniFocusScript).mockResolvedValue({
      success: true, id: 'pRoj1', name: 'Plan launch', folder: 'Work', subtaskCount: 3,
    });
    const r = await handler({ id: 'tAsk1', name: 'ignored', folderName: 'Work' }, extra);
    expect(executeOmniFocusScript).toHaveBeenCalledWith('@convertTaskToProject.js', ['tAsk1', '', 'Work']);
    expect(r.isError).toBeUndefined();
    expect(textOf(r)).toContain('Plan launch');
    expect(textOf(r)).toContain('3 subtask(s)');
    expect(textOf(r)).toContain('id: pRoj1');
  });

  it('falls back to name when no id is given', async () => {
    vi.mocked(executeOmniFocusScript).mockResolvedValue({ success: true, id: 'p', name: 'X', folder: null, subtaskCount: 0 });
    await handler({ name: 'X' }, extra);
    expect(executeOmniFocusScript).toHaveBeenCalledWith('@convertTaskToProject.js', ['', 'X', '']);
  });

  it('reports script errors as an error result', async () => {
    vi.mocked(executeOmniFocusScript).mockResolvedValue({ error: 'Task not found' });
    const r = await handler({ id: 'nope' }, extra);
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain('Task not found');
  });
});
