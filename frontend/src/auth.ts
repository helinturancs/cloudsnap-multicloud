import {
  PublicClientApplication,
  type AccountInfo,
  type Configuration,
} from '@azure/msal-browser';

const clientId =
  (import.meta.env.VITE_ENTRA_CLIENT_ID as string | undefined) || '';
const tenantId =
  (import.meta.env.VITE_ENTRA_TENANT_ID as string | undefined) || 'common';
const apiScope =
  (import.meta.env.VITE_ENTRA_API_SCOPE as string | undefined) ||
  `api://${clientId}/Photos.Access`;

export const isEntraConfigured =
  Boolean(clientId) && clientId !== 'your-entra-spa-client-id';

const msalConfig: Configuration = {
  auth: {
    clientId: clientId || '00000000-0000-0000-0000-000000000000',
    authority: `https://login.microsoftonline.com/${tenantId}`,
    redirectUri: window.location.origin,
  },
  cache: {
    cacheLocation: 'sessionStorage',
  },
};

export const msalInstance = new PublicClientApplication(msalConfig);

let msalReady = false;

export async function ensureMsalReady(): Promise<void> {
  if (!msalReady) {
    await msalInstance.initialize();
    await msalInstance.handleRedirectPromise();
    msalReady = true;
  }
}

export async function signInWithEntra(): Promise<AccountInfo> {
  await ensureMsalReady();
  const result = await msalInstance.loginPopup({
    scopes: ['openid', 'profile', 'email', apiScope],
  });
  msalInstance.setActiveAccount(result.account);
  return result.account;
}

export async function signOutFromEntra(): Promise<void> {
  await ensureMsalReady();
  const account =
    msalInstance.getActiveAccount() ?? msalInstance.getAllAccounts()[0];
  if (account) {
    await msalInstance.logoutPopup({ account });
  }
}

export async function getApiAccessToken(): Promise<string> {
  await ensureMsalReady();
  const account =
    msalInstance.getActiveAccount() ?? msalInstance.getAllAccounts()[0];
  if (!account) {
    throw new Error('No active Microsoft Entra ID session');
  }

  try {
    const result = await msalInstance.acquireTokenSilent({
      account,
      scopes: [apiScope],
    });
    return result.accessToken;
  } catch {
    const result = await msalInstance.acquireTokenPopup({
      account,
      scopes: [apiScope],
    });
    return result.accessToken;
  }
}
