import { FolderKanban, ListOrdered, Users } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ListsTab } from './ListsTab'
import { PeopleTab } from './PeopleTab'
import { ProjectsTab } from './ProjectsTab'

const TABS = ['lists', 'people', 'projects'] as const

export function AdminPage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t === params.get('tab')) ?? 'lists'
  return (
    <div>
      <PageHeader
        title="Admin settings"
        highlight="Admin"
        description="Dropdown lists, people and project teams, so the app fits how each team works."
      />
      <Tabs value={tab} onValueChange={(t) => setParams({ tab: t }, { replace: true })} className="gap-6">
        <TabsList className="h-10 w-full rounded-full p-1 sm:w-fit">
          <TabsTrigger value="lists" className="rounded-full px-4">
            <ListOrdered /> Lists
          </TabsTrigger>
          <TabsTrigger value="people" className="rounded-full px-4">
            <Users /> People
          </TabsTrigger>
          <TabsTrigger value="projects" className="rounded-full px-4">
            <FolderKanban /> Projects
          </TabsTrigger>
        </TabsList>
        <TabsContent value="lists">
          <ListsTab />
        </TabsContent>
        <TabsContent value="people">
          <PeopleTab />
        </TabsContent>
        <TabsContent value="projects">
          <ProjectsTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
