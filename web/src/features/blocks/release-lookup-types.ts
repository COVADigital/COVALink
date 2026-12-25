/** What a release lookup answers (features/media/release-lookup.ts), shared with the editor. */
export type ReleaseLookup =
  | { found: true; releaseId: string; title: string; artist?: string; date?: string; preview?: string }
  | { found: false; releaseId: string; note: string };

export const MANUAL_NOTE = "No details were found for this one. Type the title, artist and date in yourself.";
export const ISRC_NOTE = "We can't look up ISRCs. Paste the Spotify link instead to fill in the title and cover, or type the details in.";
