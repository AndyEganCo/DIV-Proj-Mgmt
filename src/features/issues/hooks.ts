import { useMutation, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  deleteIssues,
  getCurrentUserId,
  getDeleteRights,
  getIssueColumnPrefs,
  getIssueListExport,
  listDeletedIssues,
  listIssueRows,
  purgeIssue,
  restoreIssues,
  saveIssueColumnPrefs,
  type IssueRowScope,
} from '@/data/api'
import { downloadTracker } from '@/features/meeting/xlsx'
import { DEFAULT_COLUMNS, ISSUE_COLUMNS } from './columns'
import { DEFAULT_QUERY, parseIssueQuery, SORT_KEYS, toSearchParams, type IssueQuery, type SortKey } from './query'

export const useIssueRows = (scope: IssueRowScope) =>
  useQuery({ queryKey: ['issueRows', scope], queryFn: () => listIssueRows(scope) })

/** The list query, read from and written to the URL. */
export function useIssueQuery() {
  const [params, setParams] = useSearchParams()
  const query = useMemo(() => parseIssueQuery(params), [params])
  const update = useCallback(
    (patch: Partial<IssueQuery>) => setParams(toSearchParams({ ...parseIssueQuery(params), ...patch }), { replace: true }),
    [params, setParams],
  )
  // Layout and grouping are how you look at the issues, not a filter, so a reset keeps them
  const reset = useCallback(
    (keep: Partial<IssueQuery> = {}) => {
      const { layout, group } = parseIssueQuery(params)
      setParams(toSearchParams({ ...DEFAULT_QUERY, layout, group, ...keep }), { replace: true })
    },
    [params, setParams],
  )
  return { query, update, reset }
}

/** Visible columns, saved per signed in user. Locked columns are always on. */
export function useIssueColumns() {
  const userId = getCurrentUserId()
  const [visible, setVisible] = useState<SortKey[]>(() => {
    const saved = getIssueColumnPrefs(userId)?.filter((c): c is SortKey => (SORT_KEYS as readonly string[]).includes(c))
    return saved?.length ? saved : DEFAULT_COLUMNS
  })
  const columns = useMemo(() => ISSUE_COLUMNS.filter((c) => c.locked || visible.includes(c.id)), [visible])
  const toggle = useCallback(
    (id: SortKey) =>
      setVisible((prev) => {
        const next = prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
        saveIssueColumnPrefs(userId, next)
        return next
      }),
    [userId],
  )
  const resetColumns = useCallback(() => {
    saveIssueColumnPrefs(userId, DEFAULT_COLUMNS)
    setVisible(DEFAULT_COLUMNS)
  }, [userId])
  return { columns, visible, toggle, resetColumns }
}

/** Builds the workbook for the issues on screen, in their order, and starts the download. Resolves to the export. */
export const useExportIssues = (scope: IssueRowScope) =>
  useMutation({
    mutationFn: async (issueIds: string[]) => {
      const data = await getIssueListExport(issueIds, scope)
      await downloadTracker(data)
      return data
    },
  })

// ---------------------------------------------------------------- deleting issues

export const useDeleteRights = () => useQuery({ queryKey: ['issueDeleteRights'], queryFn: getDeleteRights })
export const useDeletedIssues = () => useQuery({ queryKey: ['deletedIssues'], queryFn: listDeletedIssues })
export const useDeleteIssues = () => useMutation({ mutationFn: (ids: string[]) => deleteIssues(ids) })
export const useRestoreIssues = () => useMutation({ mutationFn: (ids: string[]) => restoreIssues(ids) })
export const usePurgeIssue = () => useMutation({ mutationFn: (id: string) => purgeIssue(id) })
