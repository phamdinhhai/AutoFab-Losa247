/** Parse invalid input without requiring the newer URL.parse type declarations. */
export function parseUrl(value: string): URL | null {
  return URL.canParse(value) ? new URL(value) : null;
}
