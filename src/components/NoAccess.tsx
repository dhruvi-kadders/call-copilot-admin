/** Shown where an admin lacks the permission for a page or section. */
export function NoAccess({ what }: { what: string }) {
  return (
    <div className="empty" role="status">
      You don&apos;t have access to {what}. Ask a super admin to give you this permission.
    </div>
  )
}
