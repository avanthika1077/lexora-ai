// Session bearer token kept strictly in JS memory (never written to localStorage/sessionStorage)
let currentToken: string | null = null;

export function setSessionToken(token: string | null): void {
  currentToken = token;
}

export function getSessionToken(): string | null {
  return currentToken;
}

export function clearSessionToken(): void {
  currentToken = null;
}
