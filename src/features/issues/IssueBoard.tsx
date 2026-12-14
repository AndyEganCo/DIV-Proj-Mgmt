import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, GripVertical, MoreHorizontal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { UserAvatar } from '@/components/UserAvatar'
import { BOARD_NONE, isClosed, listProjectMembers, moveIssueOnBoard, type BoardGroupBy, type IssueRow } from '@/data/api'
import { ISSUE_STATUSES, type Id, type IssueStatus } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { boardColumns, boardKey, GROUP_LABELS, moveMessage, type BoardColumn } from './board'
import { CloseIssueDialog } from './detail/CloseIssueDialog'
import { issueLink } from './IssueTable'
import { useTrackerBase } from '../tracker/base'
import { displayNumber, type OpenState } from './query'

interface Props {
  rows: IssueRow[]
  groupBy: BoardGroupBy
  withProject: boolean
  projectId?: Id
  /** The Open, Closed or All filter, to explain an empty closing column */
  state: OpenState
}

type CloseTarget = { row: IssueRow; status: 'Complete' | 'Cancelled' }

/**
 * Issues as columns for punch walks and standups. Drag a card, or use the
 * card's menu, to change the field the board is grouped by. Long press to
 * drag on a phone or tablet.
 */
export function IssueBoard({ rows, groupBy, withProject, projectId, state }: Props) {
  const team = useQuery({
    queryKey: ['projectMembers', projectId],
    queryFn: () => listProjectMembers(projectId!),
    enabled: !!projectId && groupBy === 'assignee',
  })
  const queryClient = useQueryClient()
  const [pending, setPending] = useState<Record<Id, string>>({})
  const [active, setActive] = useState<IssueRow | null>(null)
  const [closing, setClosing] = useState<CloseTarget | null>(null)

  const people = useMemo(
    () => team.data?.map((m) => ({ id: m.user.id, name: m.user.name, avatarColor: m.user.avatarColor })),
    [team.data],
  )
  const columns = useMemo(() => boardColumns(rows, groupBy, { people, pending }), [rows, groupBy, people, pending])

  const move = useMutation({
    mutationFn: ({ row, by, column }: { row: IssueRow; by: BoardGroupBy; column: Pick<BoardColumn, 'key' | 'label'> }) =>
      moveIssueOnBoard(row.id, by, column.key),
    onSuccess: (result, { row, by, column }) => {
      if (result.kind === 'moved') toast.success(moveMessage(displayNumber(row, withProject), by, column))
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
    // A move shows in its new column at once, and clears once fresh rows are in
    onSettled: async (_r, _e, { row }) => {
      await queryClient.refetchQueries({ queryKey: ['issueRows'] })
      setPending((p) => Object.fromEntries(Object.entries(p).filter(([id]) => id !== row.id)))
    },
  })

  const moveTo = (row: IssueRow, key: string) => {
    const column = columns.find((c) => c.key === key)
    if (!column || (pending[row.id] ?? boardKey(row, groupBy)) === key) return
    if (groupBy === 'status') return setStatus(row, key as IssueStatus)
    setPending((p) => ({ ...p, [row.id]: key }))
    move.mutate({ row, by: groupBy, column })
  }

  /** The card menu can change status on any board. Closing always asks for the note. */
  const setStatus = (row: IssueRow, status: IssueStatus) => {
    if (status === row.status) return
    if (isClosed(status)) return setClosing({ row, status: status as CloseTarget['status'] })
    if (groupBy === 'status') setPending((p) => ({ ...p, [row.id]: status }))
    move.mutate({ row, by: 'status', column: { key: status, label: status } })
  }

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  )
  const onDragStart = (e: DragStartEvent) => setActive(rows.find((r) => r.id === e.active.id) ?? null)
  const onDragEnd = (e: DragEndEvent) => {
    setActive(null)
    const row = rows.find((r) => r.id === e.active.id)
    if (row && e.over) moveTo(row, String(e.over.id))
  }

  return (
    <>
      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)}>
        <div
          data-testid="issue-board"
          className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:snap-none sm:px-0"
          aria-label={`Issue board by ${GROUP_LABELS[groupBy].toLowerCase()}`}
          role="region"
        >
          {columns.map((c) => (
            <Column key={c.key || 'none'} column={c} groupBy={groupBy} state={state}>
              {c.rows.map((r) => (
                <DraggableCard
                  key={r.id}
                  row={r}
                  withProject={withProject}
                  groupBy={groupBy}
                  columns={columns}
                  currentKey={c.key}
                  onMove={(key) => moveTo(r, key)}
                  onStatus={(status) => setStatus(r, status)}
                  saving={r.id in pending}
                />
              ))}
            </Column>
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {active && <CardBody row={active} withProject={withProject} className="rotate-1 shadow-lg ring-2 ring-div-blue" />}
        </DragOverlay>
      </DndContext>
      <CloseIssueDialog
        issueId={closing?.row.id ?? ''}
        label={closing ? displayNumber(closing.row, withProject) : ''}
        status={closing?.status ?? null}
        onOpenChange={(open) => !open && setClosing(null)}
      />
    </>
  )
}

function Column({ column, groupBy, state, children }: { column: BoardColumn; groupBy: BoardGroupBy; state: OpenState; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key })
  const empty = column.rows.length === 0
  return (
    <section
      ref={setNodeRef}
      aria-label={`${column.label}, ${column.rows.length} ${column.rows.length === 1 ? 'issue' : 'issues'}`}
      data-testid={`board-column-${column.key || 'none'}`}
      className={cn(
        'flex w-[min(82vw,18rem)] shrink-0 snap-start flex-col rounded-3xl border bg-muted/40 p-2 transition-colors',
        isOver && 'border-div-blue bg-div-blue/10',
      )}
    >
      <header className="flex items-center gap-2 px-2 pt-1 pb-2">
        {groupBy === 'status' ? (
          <StatusBadge status={column.key as IssueStatus} />
        ) : groupBy === 'assignee' && column.key !== BOARD_NONE ? (
          <>
            <UserAvatar user={{ name: column.label, avatarColor: column.avatarColor ?? 'var(--div-navy)' }} className="size-6 text-[10px]" />
            <h3 className="truncate font-display text-sm font-semibold">{column.label}</h3>
          </>
        ) : (
          <h3 className={cn('truncate font-display text-sm font-semibold', column.key === BOARD_NONE && 'text-muted-foreground')}>{column.label}</h3>
        )}
        <span className="ml-auto rounded-full bg-background px-2 text-xs font-semibold text-muted-foreground tabular-nums">{column.rows.length}</span>
      </header>
      <div className="flex min-h-24 flex-1 flex-col gap-2">
        {children}
        {empty && (
          <p className="flex flex-1 items-center justify-center rounded-2xl border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
            {column.closes
              ? state === 'open'
                ? 'Drop here to close. Closed issues are hidden by the Open filter.'
                : 'Drop here to close.'
              : 'Drop an issue here'}
          </p>
        )}
      </div>
    </section>
  )
}

interface CardProps {
  row: IssueRow
  withProject: boolean
  groupBy: BoardGroupBy
  columns: BoardColumn[]
  currentKey: string
  onMove: (key: string) => void
  onStatus: (status: IssueStatus) => void
  saving: boolean
}

function DraggableCard({ row, withProject, groupBy, columns, currentKey, onMove, onStatus, saving }: CardProps) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: row.id })
  const navigate = useNavigate()
  const base = useTrackerBase()
  const dragged = useRef(false)
  useEffect(() => {
    if (isDragging) dragged.current = true
  }, [isDragging])

  const label = displayNumber(row, withProject)
  const status = groupBy === 'status' ? (currentKey as IssueStatus) : row.status
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      data-testid="board-card"
      onClick={(e) => {
        // A drag that ends over the card should not also open it
        if (dragged.current) {
          dragged.current = false
          return
        }
        if ((e.target as HTMLElement).closest('a,button,[role="menu"]')) return
        navigate(base + issueLink(row))
      }}
      className={cn('touch-manipulation select-none', isDragging && 'opacity-40', saving && 'animate-pulse')}
    >
      <CardBody
        row={row}
        withProject={withProject}
        menu={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="-mr-1 size-7 text-muted-foreground" aria-label={`Move ${label}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel>Status</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={status} onValueChange={(v) => onStatus(v as IssueStatus)}>
                {ISSUE_STATUSES.map((s) => (
                  <DropdownMenuRadioItem key={s} value={s}>
                    {s}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              {groupBy !== 'status' && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{GROUP_LABELS[groupBy]}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={currentKey} onValueChange={onMove}>
                    {columns.map((c) => (
                      <DropdownMenuRadioItem key={c.key || 'none'} value={c.key}>
                        {c.label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
    </div>
  )
}

function CardBody({ row, withProject, menu, className }: { row: IssueRow; withProject: boolean; menu?: React.ReactNode; className?: string }) {
  const base = useTrackerBase()
  const pastDue = (row.pastDueDays ?? 0) > 0
  return (
    <article className={cn('group cursor-grab rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-div-blue/50 active:cursor-grabbing', className)}>
      <div className="flex items-center gap-1.5">
        <GripVertical className="-ml-1 size-3.5 text-muted-foreground/50" aria-hidden />
        <span className="text-xs font-medium text-muted-foreground tabular-nums">{displayNumber(row, withProject)}</span>
        <PriorityBadge priority={row.priority} className="ml-auto px-2 text-[11px]" />
        {menu}
      </div>
      <Link to={base + issueLink(row)} className="mt-1.5 line-clamp-3 block text-sm leading-snug font-semibold hover:text-link hover:underline" draggable={false}>
        {row.title}
      </Link>
      <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        {row.assigneeId ? (
          <UserAvatar user={{ name: row.assigneeName, avatarColor: row.assigneeAvatarColor ?? 'var(--div-navy)' }} className="size-6 text-[10px]" />
        ) : (
          <span className="inline-flex size-6 items-center justify-center rounded-full border border-dashed text-[10px]" title="Unassigned">
            ?
          </span>
        )}
        <span className={cn('tabular-nums', pastDue && 'font-semibold text-div-red')}>
          {row.closedDate
            ? `Closed ${formatDate(row.closedDate, 'MMM d')}`
            : row.dueDate
              ? `Due ${formatDate(row.dueDate, 'MMM d')}${pastDue ? `, ${row.pastDueDays}d late` : ''}`
              : 'No due date'}
        </span>
        {row.photoCount > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 tabular-nums" aria-label={`${row.photoCount} ${row.photoCount === 1 ? 'photo' : 'photos'}`}>
            <Camera className="size-3.5" aria-hidden />
            {row.photoCount}
          </span>
        )}
      </div>
    </article>
  )
}
