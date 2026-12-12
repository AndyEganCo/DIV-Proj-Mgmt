import { TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { useSupersededRevisionHint } from './hooks'

/** Under an issue's linked drawing: a nudge when the revision it was found on has been replaced. */
export function SupersededRevisionHint({ revisionId }: { revisionId: string | null | undefined }) {
  const { data: hint } = useSupersededRevisionHint(revisionId)
  if (!hint) return null
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[#a35a00] dark:text-div-orange">
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      <span>
        Found on superseded rev. {hint.documentNumber} {hint.currentLabel} is current,{' '}
        <Link to={hint.currentLink} className="font-semibold underline underline-offset-2">
          check it there
        </Link>
        .
      </span>
    </p>
  )
}
