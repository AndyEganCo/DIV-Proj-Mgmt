import { describe, expect, it } from 'vitest'
import { issuesPathToTasks } from '@/lib/taskPaths'
import { appLink } from '@/emails/digest'

describe('issuesPathToTasks', () => {
  it('moves old issue paths to tasks, keeping the rest', () => {
    expect(issuesPathToTasks('/issues')).toBe('/tasks')
    expect(issuesPathToTasks('/issues?project=p-1')).toBe('/tasks?project=p-1')
    expect(issuesPathToTasks('/projects/HOWATLAN-0021142/issues')).toBe('/projects/HOWATLAN-0021142/tasks')
    expect(issuesPathToTasks('/projects/p-1/issues/i-9#updates')).toBe('/projects/p-1/tasks/i-9#updates')
    expect(issuesPathToTasks('/tracker/projects/p-1/issues/i-9')).toBe('/tracker/projects/p-1/tasks/i-9')
  })

  it('leaves other paths alone', () => {
    expect(issuesPathToTasks('/projects/p-1/tasks/i-9')).toBe('/projects/p-1/tasks/i-9')
    expect(issuesPathToTasks('/projects/p-issues/rfis')).toBe('/projects/p-issues/rfis')
    expect(issuesPathToTasks('/schedule')).toBe('/schedule')
  })

  it('sends digest links from older notices to tasks', () => {
    expect(appLink('/projects/p-1/issues/i-2')).toBe('https://beta.divprojecthub.com/projects/p-1/tasks/i-2')
  })
})
