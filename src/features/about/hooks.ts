import { useQuery } from '@tanstack/react-query'
import { getDemoStory, getRoadmap } from '@/data/api'

export const useRoadmap = () => useQuery({ queryKey: ['roadmap'], queryFn: getRoadmap })
export const useDemoStory = () => useQuery({ queryKey: ['demo-story'], queryFn: getDemoStory })
