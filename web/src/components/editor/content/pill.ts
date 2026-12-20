/** Button looks, apart from the client components so that server components can use them too. */
export const ring = "outline-none focus-visible:ring-2 focus-visible:ring-cl-accent";
export const PILL = `inline-flex min-h-10 max-ed-lg:min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium ${ring} disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0`;
export const PILL_INK = `${PILL} bg-cl-ink text-cl-surface hover:bg-cl-ink/88`;
export const PILL_QUIET = `${PILL} bg-cl-inset text-cl-ink hover:bg-cl-line`;
export const PILL_LINE = `${PILL} border border-cl-line bg-cl-surface hover:bg-cl-inset`;
