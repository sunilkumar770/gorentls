/**
 * Sanitizes input strings before embedding into PostgREST filter expressions (.or(), .filter()).
 *
 * PostgREST uses commas (,), periods (.), parentheses (()), brackets ([]), braces ({}),
 * colons (:), quotes ("), and backslashes (\) to delimit column names, operators, and logical blocks.
 * User input containing these characters could alter query structure or trigger 400 Bad Request syntax errors.
 */
export function sanitizePostgrestFilter(term: string): string {
  if (!term || typeof term !== 'string') return '';
  // Strip characters that have syntactic meaning in PostgREST filter expressions
  return term
    .replace(/[(),.\\":;[\]{}]/g, '')
    .trim();
}
