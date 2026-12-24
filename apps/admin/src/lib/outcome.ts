/** What really happened. A change that needs a second person hasn't been made yet, and says so. */
export const outcome = (data: unknown, done = 'Saved') => {
  const d = data as { waiting?: string; detail?: string } | null;
  if (d?.waiting) return 'Nothing has changed yet. A second person has to approve it.';
  return typeof d?.detail === 'string' ? d.detail : done;
};
