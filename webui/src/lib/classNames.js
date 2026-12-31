// Joins the truthy class names, so conditional classes can be written inline.
export function classNames(...values) {
  return values.filter(Boolean).join(' ');
}
