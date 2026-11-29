const PREFIX = 'custos.mobile.token.v1.'

export function readHostDeviceToken(hostId: string): Promise<string | null> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return Promise.resolve(null)
  }
  return Promise.resolve(window.localStorage.getItem(`${PREFIX}${hostId}`))
}

export function writeHostDeviceToken(hostId: string, token: string): Promise<void> {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(`${PREFIX}${hostId}`, token)
  }
  return Promise.resolve()
}

export function deleteHostDeviceToken(hostId: string): Promise<void> {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(`${PREFIX}${hostId}`)
  }
  return Promise.resolve()
}
