import { useSettings, type Account } from '../settings'

/** Whether an account is one of yours already (not a first import or a friend). */
export function useIsSaved() {
  const accounts = useSettings((s) => s.accounts)
  return (a: (Account & { friend?: boolean }) | null) =>
    !!a && !a.friend && accounts.some((x) => x.platform === a.platform && x.username === a.username.trim().toLowerCase())
}
