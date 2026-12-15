/**
 * Issues were renamed Tasks (Andy, Dec 15). App paths moved from /issues to /tasks. Links made
 * before the rename (notices in the database, emails already sent) still say /issues: this turns
 * them into the new path. Only a whole /issues path segment changes; anything else is left as is.
 *
 * No imports, so the email templates (which also run in Deno) can use it.
 */
export function issuesPathToTasks(path: string): string {
  return path.replace(/(^|\/)issues(?=\/|$|\?|#)/, '$1tasks')
}
