import { executeOmniFocusScript } from '../../utils/scriptExecution.js';

export interface ConvertTaskToProjectParams {
  id?: string;          // ID of the task to convert
  name?: string;        // Name of the task (used only if id is not given; must be unique)
  folderName?: string;  // Folder for the new project (default: beside the task's current project)
}

export interface ConvertTaskToProjectResult {
  success: boolean;
  id?: string;
  name?: string;
  folder?: string | null;
  subtaskCount?: number;
  error?: string;
}

/**
 * Convert a task and its subtasks into a project via Omni Automation's
 * convertTasksToProjects(). Arguments reach the script through the quoted argv
 * prelude, never by string splicing.
 */
export async function convertTaskToProject(
  params: ConvertTaskToProjectParams
): Promise<ConvertTaskToProjectResult> {
  try {
    const result = await executeOmniFocusScript('@convertTaskToProject.js', [
      params.id ?? '',
      params.id ? '' : params.name ?? '',
      params.folderName ?? '',
    ]);
    if (result?.error) return { success: false, error: result.error };
    if (!result?.success) return { success: false, error: 'Unexpected result from OmniFocus' };
    return {
      success: true,
      id: result.id,
      name: result.name,
      folder: result.folder,
      subtaskCount: result.subtaskCount,
    };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}
