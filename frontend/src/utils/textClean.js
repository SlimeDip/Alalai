// Drops the "Planning estimate:" label but keeps the amount text that follows it.
export function stripPlanningEstimate(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/Planning estimate:\s*(\S)/gi, (_, first) => first.toUpperCase())
    .trim();
}
