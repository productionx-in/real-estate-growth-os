// lib/auth/sign-in-message.ts — what a person is shown when sign-in fails. Only messages written for people pass
// through; anything technical (a missing setting, a library error, a network failure) becomes one calm sentence and
// the detail goes to the browser console and logs instead of the screen.

export const SIGN_IN_UNAVAILABLE = 'Sign-in isn’t available right now. Please try again in a few minutes.'

const KNOWN: Array<[RegExp, string]> = [
  [/invalid login credentials/i, 'That email and password don’t match. Try again or reset your password.'],
  [/banned/i, 'This login is switched off. If it is the demo, ask RE to turn demo access on.'],
  [/email not confirmed/i, 'Confirm your email first — open the link we sent you, then sign in.'],
  [/rate limit|too many requests|security purposes/i, 'Too many attempts. Wait a minute, then try again.'],
  [/user not found/i, 'We couldn’t find an account with that email.'],
]

/** A person-readable message for a failed sign-in or password-reset request. */
export function signInErrorMessage(raw: unknown): string {
  const message = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : ''
  if (message === SIGN_IN_UNAVAILABLE) return message
  for (const [pattern, text] of KNOWN) if (pattern.test(message)) return text
  if (message) console.error('[sign-in]', message)
  return SIGN_IN_UNAVAILABLE
}
