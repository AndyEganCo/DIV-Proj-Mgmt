import { useMutation, useQuery } from '@tanstack/react-query'
import {
  applyProjectTemplate,
  createLesson,
  getProjectLessons,
  listLessons,
  listProjectTemplates,
  saveProjectAsTemplate,
  toggleLessonHelpful,
  type LessonInput,
  type LessonQuery,
} from '@/data/api'

export const useLessons = (q: LessonQuery) => useQuery({ queryKey: ['lessons', q], queryFn: () => listLessons(q) })
export const useProjectLessons = (projectId: string) =>
  useQuery({ queryKey: ['project-lessons', projectId], queryFn: () => getProjectLessons(projectId), enabled: !!projectId })
export const useProjectTemplates = () => useQuery({ queryKey: ['project-templates'], queryFn: listProjectTemplates })
export const useCreateLesson = () => useMutation({ mutationFn: (input: LessonInput) => createLesson(input) })
export const useToggleHelpful = () => useMutation({ mutationFn: (id: string) => toggleLessonHelpful(id) })
export const useSaveTemplate = () =>
  useMutation({
    mutationFn: ({ projectId, name, description }: { projectId: string; name: string; description: string }) =>
      saveProjectAsTemplate(projectId, name, description),
  })
export const useApplyProjectTemplate = () =>
  useMutation({ mutationFn: ({ templateId, projectId }: { templateId: string; projectId: string }) => applyProjectTemplate(templateId, projectId) })
