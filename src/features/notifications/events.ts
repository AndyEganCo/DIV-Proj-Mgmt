import {
  LifeBuoy,
  Send,
  Receipt,
  ShieldAlert,
  AlarmClock,
  NotebookPen,
  AtSign,
  BadgeCheck,
  CalendarCheck,
  Clock,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CalendarMinus,
  CalendarX,
  CircleCheck,
  ClipboardCheck,
  ClipboardX,
  CirclePlus,
  FileCheck2,
  FileInput,
  FileQuestion,
  FileStack,
  FilePen,
  FileText,
  Handshake,
  Lightbulb,
  MessageSquare,
  MessageSquareReply,
  MessagesSquare,
  PackageCheck,
  PackageX,
  PenLine,
  Stamp,
  TriangleAlert,
  Undo2,
  UserCheck,
  type LucideIcon,
} from 'lucide-react'
import { formatDistanceToNowStrict, isToday, isYesterday, parseISO, format } from 'date-fns'
import type { NotificationEvent } from '@/data/types'

type Tone = 'info' | 'warn' | 'danger' | 'done'

export const EVENT_META: Record<NotificationEvent, { label: string; icon: LucideIcon; tone: Tone }> = {
  'issue.created': { label: 'Issue created', icon: CirclePlus, tone: 'info' },
  'issue.assigned': { label: 'Issue assigned', icon: UserCheck, tone: 'info' },
  'issue.changed': { label: 'Issue updated', icon: PenLine, tone: 'info' },
  'issue.commented': { label: 'New update', icon: MessageSquare, tone: 'info' },
  'issue.mentioned': { label: 'Mention', icon: AtSign, tone: 'info' },
  'issue.replied': { label: 'Reply', icon: MessageSquareReply, tone: 'info' },
  'issue.closed': { label: 'Issue closed', icon: CircleCheck, tone: 'done' },
  'issue.dueSoon': { label: 'Due soon', icon: AlarmClock, tone: 'warn' },
  'issue.pastDue': { label: 'Past due', icon: TriangleAlert, tone: 'danger' },
  'assignment.booked': { label: 'Booked', icon: CalendarCheck, tone: 'info' },
  'assignment.changed': { label: 'Booking changed', icon: CalendarClock, tone: 'info' },
  'assignment.removed': { label: 'Booking removed', icon: CalendarX, tone: 'warn' },
  'document.revised': { label: 'New revision', icon: FileStack, tone: 'info' },
  'shipment.late': { label: 'Shipment late', icon: PackageX, tone: 'danger' },
  'shipment.delivered': { label: 'Delivered', icon: PackageCheck, tone: 'done' },
  'meeting.digest': { label: 'Weekly meeting digest', icon: CalendarDays, tone: 'info' },
  'request.created': { label: 'Booking request', icon: CalendarPlus, tone: 'info' },
  'request.approved': { label: 'Request approved', icon: CalendarCheck, tone: 'done' },
  'request.declined': { label: 'Request declined', icon: CalendarX, tone: 'warn' },
  'timeOff.added': { label: 'Time off added', icon: CalendarMinus, tone: 'info' },
  'schedule.summary': { label: 'Sprint summary', icon: CalendarRange, tone: 'info' },
  'checklist.failed': { label: 'Checklist line failed', icon: ClipboardX, tone: 'danger' },
  'checklist.signedOff': { label: 'Checklist signed off', icon: ClipboardCheck, tone: 'done' },
  'client.approvalRequested': { label: 'Sign off requested', icon: Stamp, tone: 'info' },
  'client.approved': { label: 'Client signed off', icon: BadgeCheck, tone: 'done' },
  'client.rejected': { label: 'Client sent back', icon: Undo2, tone: 'warn' },
  'client.commented': { label: 'Client message', icon: MessagesSquare, tone: 'info' },
  'portal.invited': { label: 'Portal invite', icon: Send, tone: 'info' },
  'portal.inviteAccepted': { label: 'Joined the portal', icon: BadgeCheck, tone: 'done' },
  'portal.inviteRequested': { label: 'Portal access request', icon: CirclePlus, tone: 'warn' },
  'feature.status': { label: 'Feature request', icon: Lightbulb, tone: 'info' },
  'feature.commented': { label: 'Feature request comment', icon: MessageSquare, tone: 'info' },
  'portal.message': { label: 'Portal message', icon: MessagesSquare, tone: 'info' },
  'portal.serviceRequested': { label: 'Service request', icon: LifeBuoy, tone: 'warn' },
  'statusReport.published': { label: 'Status report', icon: FileText, tone: 'info' },
  'schedule.slipped': { label: 'Schedule slipped', icon: CalendarClock, tone: 'warn' },
  'siteLog.submitted': { label: 'Daily log', icon: NotebookPen, tone: 'info' },
  'rfi.sent': { label: 'RFI sent', icon: FileQuestion, tone: 'info' },
  'rfi.answered': { label: 'RFI answered', icon: MessageSquareReply, tone: 'info' },
  'rfi.closed': { label: 'RFI closed', icon: CircleCheck, tone: 'done' },
  'submittal.submitted': { label: 'Submittal for review', icon: FileInput, tone: 'info' },
  'submittal.returned': { label: 'Submittal returned', icon: FileCheck2, tone: 'info' },
  'risk.assigned': { label: 'Risk', icon: ShieldAlert, tone: 'warn' },
  'minutes.published': { label: 'Minutes', icon: NotebookPen, tone: 'info' },
  'expense.submitted': { label: 'Expenses submitted', icon: Receipt, tone: 'info' },
  'expense.approved': { label: 'Expense approved', icon: Receipt, tone: 'done' },
  'expense.rejected': { label: 'Expense sent back', icon: Receipt, tone: 'warn' },
  'client.weeklyUpdate': { label: 'Client update', icon: Send, tone: 'info' },
  'service.handoff': { label: 'Service handoff', icon: LifeBuoy, tone: 'info' },
  'service.ticket': { label: 'Service ticket', icon: LifeBuoy, tone: 'warn' },
  'timesheet.submitted': { label: 'Timesheet submitted', icon: Clock, tone: 'info' },
  'timesheet.approved': { label: 'Timesheet approved', icon: Clock, tone: 'done' },
  'timesheet.returned': { label: 'Timesheet returned', icon: Clock, tone: 'warn' },
  'timesheet.reminder': { label: 'Timesheet reminder', icon: Clock, tone: 'warn' },
  'drawings.phase': { label: 'Drawings moved phase', icon: FileText, tone: 'info' },
  'changeOrder.submitted': { label: 'Change order to approve', icon: FilePen, tone: 'info' },
  'changeOrder.approved': { label: 'Change order approved', icon: BadgeCheck, tone: 'done' },
  'changeOrder.rejected': { label: 'Change order sent back', icon: Undo2, tone: 'warn' },
  'changeOrder.sent': { label: 'Change order to sign', icon: FilePen, tone: 'info' },
  'changeOrder.signed': { label: 'Change order signed', icon: BadgeCheck, tone: 'done' },
  'changeOrder.declined': { label: 'Change order declined', icon: Undo2, tone: 'warn' },
  'closeout.signoffRequested': { label: 'Closeout sign off', icon: FilePen, tone: 'info' },
  'closeout.signed': { label: 'Closeout signed', icon: BadgeCheck, tone: 'done' },
  'closeout.closed': { label: 'Project closed out', icon: BadgeCheck, tone: 'done' },
  'project.converted': { label: 'New project', icon: Handshake, tone: 'info' },
  'project.roleAssigned': { label: 'Added to a team', icon: UserCheck, tone: 'info' },
}

/** Status colors carry meaning only: red late, orange soon, capri done. Everything else is brand blue. */
export const TONE_CLASS: Record<Tone, string> = {
  info: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  warn: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  danger: 'bg-div-red/15 text-div-red',
  done: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

/** "5 min ago". A time a little in the future (clock skew, seeded jobs) reads as just now. */
export function timeAgo(iso: string, ref = new Date()) {
  const d = parseISO(iso)
  if (d.getTime() > ref.getTime() - 45_000) return 'just now'
  return `${formatDistanceToNowStrict(d)} ago`
}

export function dayLabel(iso: string) {
  const d = parseISO(iso)
  if (isToday(d)) return 'Today'
  if (isYesterday(d)) return 'Yesterday'
  return format(d, 'EEEE, MMM d')
}

/** Groups an already sorted list by local calendar day, keeping order. */
export function groupByDay<T extends { createdAt: string }>(items: T[]) {
  const groups: { label: string; items: T[] }[] = []
  for (const item of items) {
    const label = dayLabel(item.createdAt)
    const last = groups.at(-1)
    if (last?.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}
