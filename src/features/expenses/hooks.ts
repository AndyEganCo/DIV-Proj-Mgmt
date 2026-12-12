import { useMutation, useQuery } from '@tanstack/react-query'
import {
  createExpense,
  decideExpense,
  deleteExpense,
  listExpenseApprovals,
  listMyExpenses,
  listProjectExpenseTotals,
  readReceipt,
  submitExpenses,
  type ExpenseInput,
} from '@/data/api'

export const useMyExpenses = () => useQuery({ queryKey: ['expenses', 'mine'], queryFn: listMyExpenses })
export const useExpenseApprovals = () => useQuery({ queryKey: ['expenses', 'approvals'], queryFn: listExpenseApprovals })
export const useProjectExpenseTotals = () => useQuery({ queryKey: ['expenses', 'by-project'], queryFn: listProjectExpenseTotals })
export const useCreateExpense = () => useMutation({ mutationFn: (input: ExpenseInput) => createExpense(input) })
export const useSubmitExpenses = () => useMutation({ mutationFn: (ids: string[]) => submitExpenses(ids) })
export const useDeleteExpense = () => useMutation({ mutationFn: (id: string) => deleteExpense(id) })
export const useDecideExpense = () =>
  useMutation({ mutationFn: ({ id, approve, note }: { id: string; approve: boolean; note?: string }) => decideExpense(id, approve, note) })
export const useReadReceipt = () => useMutation({ mutationFn: (fileName: string) => readReceipt(fileName) })
