export const VIEWS = ['terminal', 'graph', 'files'];

export function viewAt({ top, height }, viewport) {
  const step = Math.floor((-top / Math.max(1, height - viewport)) * VIEWS.length);
  return VIEWS[Math.min(VIEWS.length - 1, Math.max(0, step))];
}

export function scrollFor(view, { top, height }, viewport) {
  return top + ((VIEWS.indexOf(view) + 0.5) * (height - viewport)) / VIEWS.length;
}
