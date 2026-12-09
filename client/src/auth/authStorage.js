const accessTokenKey = 'hireflow.accessToken'

export function getAccessToken() {
  return window.sessionStorage.getItem(accessTokenKey)
}

export function setAccessToken(token) {
  window.sessionStorage.setItem(accessTokenKey, token)
}

export function clearAccessToken() {
  window.sessionStorage.removeItem(accessTokenKey)
}
