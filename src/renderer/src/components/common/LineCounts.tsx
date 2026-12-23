export function LineCounts({ additions, deletions }: { additions?: number; deletions?: number }) {
  if (!additions && !deletions) return null
  return (
    <span className="ui-lines">
      {!!additions && <span className="ui-lines-add">+{additions}</span>}
      {!!deletions && <span className="ui-lines-del">−{deletions}</span>}
    </span>
  )
}
