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

// "water_ingress_flooding, structural_roofing" -> "Water ingress flooding, Structural roofing".
// Accepts a comma-separated string or a list; text that is already readable passes through.
export function formatNeedsList(value) {
  const items = (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((item) => String(item).trim())
    .filter(Boolean)
    .map((item) => (/_/.test(item) ? item.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase() : item));
  const text = items.join(', ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}
