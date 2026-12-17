// claude-opus-4-5-20251101 -> Opus 4.5, claude-3-5-sonnet-20241022 -> Sonnet 3.5, claude-fable-5-2 -> Fable 5.2
export function modelLabel(id: string | null | undefined): string | null {
  if (!id || id === '<synthetic>') return null;
  const bare = id
    .toLowerCase()
    .replace(/\[.*?\]/g, '')
    .replace(/^.*?claude-/, '')
    .replace(/[-@]\d{8}$/, '')
    .replace(/-v\d+(:\d+)?$/, '');
  const parts = bare.split('-').filter(Boolean);
  const family = parts.find(p => /^[a-z]+$/.test(p));
  const version = parts.filter(p => /^\d{1,2}$/.test(p)).join('.');
  if (!family) return id;
  const name = family[0]!.toUpperCase() + family.slice(1);
  return version ? `${name} ${version}` : name;
}
