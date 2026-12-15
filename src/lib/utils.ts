import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Join the parts of a byline, such as a person's title and company, skipping blank parts so a missing
 * title never leaves a stray separator (", AE CO"). Use it for every "title, company" style line.
 */
export function joinParts(parts: ReadonlyArray<string | null | undefined | false>, separator = ', '): string {
  return parts
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean)
    .join(separator)
}
