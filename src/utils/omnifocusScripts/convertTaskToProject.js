// OmniJS script: convert an existing task (with its subtasks) into a project.
// argv = [taskId, taskName, folderName]; any of them may be "".
(() => {
  try {
    const [taskId, taskName, folderName] = typeof argv !== "undefined" ? argv : ["", "", ""];

    let task = null;
    if (taskId) {
      task = Task.byIdentifier(taskId);
    } else if (taskName) {
      const matches = flattenedTasks.filter(t => t.name === taskName);
      if (matches.length > 1) {
        return JSON.stringify({
          error: `${matches.length} tasks are named "${taskName}"; pass id to say which one`
        });
      }
      task = matches[0] || null;
    } else {
      return JSON.stringify({ error: "Either id or name must be provided" });
    }
    if (!task) return JSON.stringify({ error: "Task not found" });
    if (task.project) {
      return JSON.stringify({ error: "This is already a project, not a task" });
    }

    // Where the new project goes: the named folder, else next to the project the
    // task came from, else the top level of the library.
    let position;
    if (folderName) {
      const folders = flattenedFolders.filter(f => f.name === folderName);
      if (folders.length === 0) return JSON.stringify({ error: `Folder not found: ${folderName}` });
      if (folders.length > 1) {
        return JSON.stringify({ error: `${folders.length} folders are named "${folderName}"; rename one or pick another` });
      }
      position = folders[0].ending;
    } else {
      const source = task.containingProject;
      position = source && source.parentFolder ? source.parentFolder.ending : library.ending;
    }

    const subtaskCount = task.flattenedChildren.length;
    const created = convertTasksToProjects([task], position);
    if (!created || created.length !== 1) {
      return JSON.stringify({ error: "OmniFocus did not return the converted project" });
    }
    const project = created[0];
    return JSON.stringify({
      success: true,
      // Root-task id, the one edit_item/remove_item/query_omnifocus use for projects (#77).
      id: project.task.id.primaryKey,
      name: project.name,
      folder: project.parentFolder ? project.parentFolder.name : null,
      subtaskCount
    });
  } catch (e) {
    return JSON.stringify({ error: String(e && e.message ? e.message : e) });
  }
})();
