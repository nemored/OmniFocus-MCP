import { z } from 'zod';
import { convertTaskToProject } from '../primitives/convertTaskToProject.js';
import { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';

export const schema = z.object({
  id: z.string().optional().describe("Task ID"),
  name: z.string().optional().describe("Task name (if no id; unique)"),
  folderName: z.string().optional().describe("Target folder (default: current one)")
});

export async function handler(args: z.infer<typeof schema>, extra: RequestHandlerExtra) {
  if (!args.id && !args.name) {
    return {
      content: [{ type: "text" as const, text: "Either id or name must be provided to convert a task." }],
      isError: true
    };
  }

  const result = await convertTaskToProject(args);

  if (!result.success) {
    return {
      content: [{ type: "text" as const, text: `Failed to convert task to project: ${result.error}` }],
      isError: true
    };
  }

  const where = result.folder ? ` in folder "${result.folder}"` : '';
  const subs = result.subtaskCount ? ` with ${result.subtaskCount} subtask(s)` : '';
  return {
    content: [{
      type: "text" as const,
      text: `✅ Task converted to project "${result.name}"${where}${subs} (id: ${result.id}).`
    }]
  };
}
