// Pure validation for author identity (user.name / user.email).

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+$/

export function identityProblem(name: string, email: string, saved: { name: string; email: string }): string | null {
  const wrongName = name.trim() !== saved.name ? validateIdentity(name, 'name@example.com') : null
  return wrongName ?? (email.trim() !== saved.email ? validateIdentity('Name', email) : null)
}

export function validateIdentity(name: string, email: string): string | null {
  if (!name.trim()) return 'Name is required'
  if (/[<>\n]/.test(name)) return 'Name cannot contain < > or line breaks'
  if (!email.trim()) return 'Email is required'
  if (!EMAIL_RE.test(email.trim())) return 'Enter a valid email address'
  return null
}
