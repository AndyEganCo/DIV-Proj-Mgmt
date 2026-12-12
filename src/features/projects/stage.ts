import type { ProjectStage } from '@/data/types'

export const STAGES: ProjectStage[] = ['handoff', 'engineering', 'procurement', 'install', 'commissioning', 'closeout']
export const STAGE_LABEL: Record<ProjectStage, string> = {
  handoff: 'Handoff',
  engineering: 'Engineering',
  procurement: 'Procurement',
  install: 'Install',
  commissioning: 'Commissioning',
  closeout: 'Closeout',
}
