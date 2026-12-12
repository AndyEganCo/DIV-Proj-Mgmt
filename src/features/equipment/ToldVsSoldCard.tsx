import { Link } from 'react-router'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { ToldVsSoldState } from '@/data/api'
import { cn } from '@/lib/utils'
import { money } from './components'
import { useToldVsSold } from './hooks'

const MEANING: Record<Exclude<ToldVsSoldState, 'Match'>, string> = {
  'BOM only': 'On the BOM, not sold. Needs a CO or a design change.',
  'More on BOM': 'BOM needs more than the IR holds. Price the difference as a CO.',
  'IR only': 'Sold, not on the BOM. Confirm before it is bought.',
  'More on IR': 'IR holds more than the BOM. Update the BOM or credit it.',
}

/**
 * Told vs sold: the current BOM revision (what engineering says to build) against
 * the D365 Items Required (what was sold, plus signed change orders).
 */
export function ToldVsSoldCard({ projectId }: { projectId: string }) {
  const { data } = useToldVsSold(projectId)
  if (!data) return null
  const clean = data.differences.length === 0
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="font-display text-base">Told vs sold</CardTitle>
          <span
            className={cn(
              'rounded-md px-2 py-0.5 text-xs font-semibold',
              clean ? 'bg-div-capri/15 text-[#00776f] dark:text-div-capri' : 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
            )}
          >
            {clean ? 'BOM matches the IR' : `${data.differences.length} to resolve`}
          </span>
        </div>
        <CardDescription className="text-xs">
          {data.bom ? (
            <>
              <Link to={`../documents/${data.bom.documentId}`} relative="path" className="text-div-blue-deep hover:underline dark:text-div-blue">
                BOM {data.bom.label}
              </Link>{' '}
              against the D365 Items Required.
            </>
          ) : (
            'No BOM yet.'
          )}{' '}
          {data.matches} parts match. {data.tbdLines} TBD lines hold {money(data.tbdPrice)}
          {data.unsoldValue > 0 && <>. Unsold gear on the BOM is about {money(data.unsoldValue)}</>}.
        </CardDescription>
      </CardHeader>
      {!clean && (
        <CardContent className="px-4">
          <ul className="divide-y rounded-lg border">
            {data.differences.map((r) => (
              <li key={r.partNumber} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {r.manufacturer} <span className="font-mono">{r.partNumber}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">{MEANING[r.state as Exclude<ToldVsSoldState, 'Match'>]}</div>
                </div>
                <div className="text-xs tabular-nums text-muted-foreground">
                  BOM <span className="font-semibold text-foreground">{r.bomQty}</span> · IR <span className="font-semibold text-foreground">{r.irQty}</span>
                </div>
                <span className="rounded-md bg-div-orange/15 px-2 py-0.5 text-xs font-semibold text-[#a35a00] dark:text-div-orange">{r.state}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  )
}
