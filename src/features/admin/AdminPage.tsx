import { BellRing, Eye, FolderKanban, ListOrdered, PencilRuler, Users } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { featureOn } from '@/app/features'
import { PageHeader } from '@/components/PageHeader'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DrawingDefaultsTab } from './DrawingDefaultsTab'
import { ListsTab } from './ListsTab'
import { PeopleTab } from './PeopleTab'
import { ProjectsTab } from './ProjectsTab'
import { RemindersTab } from './RemindersTab'
import { ViewsTab } from './ViewsTab'

const TABS = ['lists', 'drawings', 'people', 'views', 'projects', 'reminders'] as const

export function AdminPage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t === params.get('tab')) ?? 'lists'
  // The beta has project teams only, until the other settings work on real data
  if (!featureOn('adminSettings'))
    return (
      <div>
        <PageHeader title="Project teams" description="Who is on each project. People see only the projects they are on." />
        <ProjectsTab />
      </div>
    )
  return (
    <div>
      <PageHeader
        title="Admin settings"
        highlight="Admin"
        description="Dropdown lists, drawing defaults, people, who sees what, project teams and reminders, so the app fits how each team works."
      />
      <Tabs value={tab} onValueChange={(t) => setParams({ tab: t }, { replace: true })} className="gap-6">
        <TabsList className="h-10 w-full justify-start overflow-x-auto rounded-full max-sm:[&_svg]:hidden p-1 sm:w-fit">
          <TabsTrigger value="lists" className="rounded-full px-3 sm:px-4">
            <ListOrdered /> Lists
          </TabsTrigger>
          <TabsTrigger value="drawings" className="rounded-full px-3 sm:px-4">
            <PencilRuler /> Drawings
          </TabsTrigger>
          <TabsTrigger value="people" className="rounded-full px-3 sm:px-4">
            <Users /> People
          </TabsTrigger>
          <TabsTrigger value="views" className="rounded-full px-3 sm:px-4">
            <Eye /> Views
          </TabsTrigger>
          <TabsTrigger value="projects" className="rounded-full px-3 sm:px-4">
            <FolderKanban /> Projects
          </TabsTrigger>
          <TabsTrigger value="reminders" className="rounded-full px-3 sm:px-4">
            <BellRing /> Reminders
          </TabsTrigger>
        </TabsList>
        <TabsContent value="lists">
          <ListsTab />
        </TabsContent>
        <TabsContent value="drawings">
          <DrawingDefaultsTab />
        </TabsContent>
        <TabsContent value="people">
          <PeopleTab />
        </TabsContent>
        <TabsContent value="views">
          <ViewsTab />
        </TabsContent>
        <TabsContent value="projects">
          <ProjectsTab />
        </TabsContent>
        <TabsContent value="reminders">
          <RemindersTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
