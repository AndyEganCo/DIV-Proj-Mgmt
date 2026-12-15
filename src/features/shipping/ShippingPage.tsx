import { format, parseISO } from "date-fns";
import { Inbox, Mail, PackageCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  SearchSelect,
  SearchSelectGroup,
  SearchSelectOption,
} from "@/components/SearchSelect";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  InboundEmailView,
  PurchaseOrderView,
  ShipmentListItem,
} from "@/data/api";
import { daysPast, formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  LateBadge,
  ShipmentStatusBadge,
  StatTile,
  TrackingCell,
} from "./components";
import {
  useEmailReviewQueue,
  useIgnoreEmail,
  useMatchEmail,
  usePurchaseOrders,
  useShipments,
} from "./hooks";
import { ForwardEmailDialog } from "./ForwardEmailDialog";
import { ReceiveButton } from "./ReceiveDialog";
import { projectRefOf } from '@/lib/projectRef'

export function ShippingPage() {
  const { data: open, isLoading } = useShipments({ open: true });
  const { data: queue = [] } = useEmailReviewQueue();
  const { data: pos = [] } = usePurchaseOrders();
  const { data: arrived = [] } = useShipments({ open: false });
  const onSite = arrived.filter((s) => s.status === "Delivered");

  const exceptions = (open ?? [])
    .filter((s) => s.lateness.late)
    .sort((a, b) => b.lateness.daysLate - a.lateness.daysLate);
  const inTransit = (open ?? []).filter(
    (s) =>
      !s.lateness.late && (s.status === "Shipped" || s.status === "In Transit"),
  );
  const thisWeek = inTransit.filter(
    (s) => s.eta && daysPast(s.eta) >= -7,
  ).length;
  const projectsHit = new Set(exceptions.map((s) => s.po.projectId)).size;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shipping and receiving"
        highlight="Shipping"
        description={
          exceptions.length
            ? `${exceptions.length} shipments will miss their needed by date across ${projectsHit} projects.`
            : "Every open shipment is on track for its needed by date."
        }
        actions={<ForwardEmailDialog />}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          label="Late or delayed"
          value={exceptions.length}
          tone="red"
        />
        <StatTile label="In transit" value={inTransit.length} tone="blue" />
        <StatTile label="Arriving in 7 days" value={thisWeek} />
        <StatTile label="Emails to review" value={queue.length} tone="orange" />
      </div>

      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="font-display">Exceptions</CardTitle>
          <CardDescription>
            Delayed, or landing after the date install needs it. Worst first.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {isLoading && <Skeleton className="h-32 rounded-2xl" />}
          {!isLoading && exceptions.length === 0 && (
            <p className="py-4 text-sm text-muted-foreground">
              Nothing late. Every open shipment lands before it is needed.
            </p>
          )}
          {exceptions.map((s) => (
            <ShipmentRow key={s.id} s={s} />
          ))}
        </CardContent>
      </Card>

      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="font-display">In transit</CardTitle>
          <CardDescription>
            On the way and on time, soonest first.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {!isLoading && inTransit.length === 0 && (
            <p className="py-4 text-sm text-muted-foreground">
              Nothing on the road right now.
            </p>
          )}
          {inTransit.map((s) => (
            <ShipmentRow key={s.id} s={s} />
          ))}
        </CardContent>
      </Card>

      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="font-display flex items-center gap-2">
            <PackageCheck className="size-5 text-div-blue" /> On site, ready
            to check in
          </CardTitle>
          <CardDescription>
            Delivered to the job site. Count it against the packing slip and
            log anything short or damaged.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {onSite.length === 0 && (
            <p className="py-4 text-sm text-muted-foreground">
              Nothing waiting. Every delivery is checked in.
            </p>
          )}
          {onSite.map((s) => (
            <ShipmentRow key={s.id} s={s} receive />
          ))}
        </CardContent>
      </Card>

      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="font-display flex items-center gap-2">
            <Inbox className="size-5 text-div-blue" /> Inbound email queue
          </CardTitle>
          <CardDescription>
            Vendor and carrier emails forwarded to shipping@ that could not be
            matched to a PO automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-2">
          {queue.length === 0 && (
            <p className="py-4 text-sm text-muted-foreground">
              Queue is clear. Every forwarded email is matched or ignored.
            </p>
          )}
          {queue.map((e) => (
            <EmailReviewCard key={e.id} email={e} pos={pos} />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function ShipmentRow({
  s,
  receive,
}: {
  s: ShipmentListItem;
  receive?: boolean;
}) {
  return (
    <div className="grid gap-2 py-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1fr)_6.5rem] md:items-center md:gap-4">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <Link
          to={`/projects/${projectRefOf(s.po.projectId)}/shipping`}
          className="group min-w-0"
        >
          <div className="truncate text-sm font-medium group-hover:text-link">
            <span className="whitespace-nowrap">{s.po.number}</span>{" "}
            <span className="font-normal text-muted-foreground">
              · {s.po.vendor}
            </span>
          </div>
          <div className="truncate text-xs text-muted-foreground">
            <span className="font-mono">{s.projectCode}</span> {s.projectName} ·{" "}
            {s.lines.length} lines
          </div>
        </Link>
        <Dates s={s} className="md:hidden" />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <ShipmentStatusBadge status={s.status} />
        <LateBadge lateness={s.lateness} />
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <TrackingCell shipment={s} />
        </div>
        {receive && <ReceiveButton shipmentId={s.id} />}
      </div>
      <Dates s={s} className="hidden md:block" />
    </div>
  );
}

function Dates({ s, className }: { s: ShipmentListItem; className?: string }) {
  return (
    <div className={cn("shrink-0 text-right text-xs tabular-nums", className)}>
      <div
        className={cn(
          s.lateness.late ? "font-semibold text-div-red" : "text-foreground",
        )}
      >
        {s.deliveredDate
          ? `Delivered ${formatDate(s.deliveredDate, "MMM d")}`
          : s.eta
            ? `ETA ${formatDate(s.eta, "MMM d")}`
            : "No ETA"}
      </div>
      <div className="text-muted-foreground">
        Needed {formatDate(s.po.neededBy, "MMM d")}
      </div>
    </div>
  );
}

const FIELD_LABELS: [keyof InboundEmailView["extracted"], string][] = [
  ["poNumber", "PO"],
  ["vendor", "Vendor"],
  ["carrier", "Carrier"],
  ["trackingNumber", "Tracking"],
  ["shipDate", "Ship date"],
  ["eta", "ETA"],
];

export function EmailReviewCard({
  email,
  pos,
}: {
  email: InboundEmailView;
  pos: PurchaseOrderView[];
}) {
  const best = email.suggestions[0];
  const [poId, setPoId] = useState(best?.poId ?? "");
  const match = useMatchEmail();
  const ignore = useIgnoreEmail();
  const busy = match.isPending || ignore.isPending;
  const suggested = new Set(email.suggestions.map((s) => s.poId));
  const byProject = new Map<string, PurchaseOrderView[]>();
  pos
    .filter((p) => !suggested.has(p.id))
    .forEach((p) =>
      byProject.set(`${p.projectCode} ${p.projectName}`, [
        ...(byProject.get(`${p.projectCode} ${p.projectName}`) ?? []),
        p,
      ]),
    );
  const poLabel = (p: PurchaseOrderView) =>
    `${p.number} · ${p.vendor} · ${p.projectCode}`;
  const selectId = `po-${email.id}`;

  const onMatch = () => {
    const po = pos.find((p) => p.id === poId);
    match.mutate(
      { emailId: email.id, poId },
      {
        onSuccess: (s) =>
          toast.success(`Matched to ${po?.number ?? "PO"}`, {
            description: s
              ? `Shipment is now ${s.status.toLowerCase()}.`
              : "Email linked to the PO.",
          }),
        onError: (err) => toast.error(err.message),
      },
    );
  };

  return (
    <div className="rounded-2xl border p-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-div-orange/15 text-[#a35a00] dark:text-div-orange">
          <Mail className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <div className="truncate text-sm font-semibold">
              {email.subject}
            </div>
            <div className="text-xs text-muted-foreground">
              {format(parseISO(email.receivedAt), "MMM d, h:mm a")}
            </div>
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {email.from}
          </div>
          <p className="mt-2 text-sm">{email.body}</p>
        </div>
      </div>

      <dl className="mt-3 flex flex-wrap gap-2">
        {FIELD_LABELS.filter(([k]) => email.extracted[k]).map(([k, label]) => (
          <div key={k} className="rounded-full bg-muted px-3 py-1 text-xs">
            <dt className="inline text-muted-foreground">{label} </dt>
            <dd className="inline font-medium">{email.extracted[k]}</dd>
          </div>
        ))}
        {!email.extracted.poNumber && (
          <div className="rounded-full bg-div-orange/15 px-3 py-1 text-xs font-medium text-[#a35a00] dark:text-div-orange">
            No PO number found
          </div>
        )}
      </dl>

      <div className="mt-4 space-y-1.5">
        <Label htmlFor={selectId} className="text-xs">
          Match to PO
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 [&>div]:w-full">
            <SearchSelect
              id={selectId}
              value={poId}
              onChange={(e) => setPoId(e.target.value)}
              disabled={busy}
            >
              <SearchSelectOption value="">Pick a PO</SearchSelectOption>
              {email.suggestions.length > 0 && (
                <SearchSelectGroup label="Suggested">
                  {email.suggestions.map((s) => {
                    const p = pos.find((x) => x.id === s.poId);
                    return p ? (
                      <SearchSelectOption key={s.poId} value={s.poId}>
                        {poLabel(p)}
                      </SearchSelectOption>
                    ) : null;
                  })}
                </SearchSelectGroup>
              )}
              {[...byProject.entries()].map(([project, list]) => (
                <SearchSelectGroup key={project} label={project}>
                  {list.map((p) => (
                    <SearchSelectOption key={p.id} value={p.id}>
                      {poLabel(p)}
                    </SearchSelectOption>
                  ))}
                </SearchSelectGroup>
              ))}
            </SearchSelect>
          </div>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1 sm:flex-none"
              disabled={!poId || busy}
              onClick={onMatch}
            >
              Match
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="flex-1 sm:flex-none"
              disabled={busy}
              onClick={() =>
                ignore.mutate(email.id, {
                  onSuccess: () => toast("Email ignored"),
                })
              }
            >
              Ignore
            </Button>
          </div>
        </div>
        {best && poId === best.poId && (
          <p className="text-xs text-muted-foreground">
            Suggested. {best.why}.
          </p>
        )}
      </div>
    </div>
  );
}
