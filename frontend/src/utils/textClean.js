// Drops the "Planning estimate:" label but keeps the amount text that follows it.
export function stripPlanningEstimate(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/Planning estimate:\s*(\S)/gi, (_, first) => first.toUpperCase())
    .trim();
}

// "structural_roofing" -> "Structural roofing"; labels that are already readable pass through.
export function formatCategoryLabel(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}
