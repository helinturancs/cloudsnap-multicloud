declare global {
  interface Window {
    dataLayer: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const measurementId = import.meta.env.VITE_GA4_MEASUREMENT_ID as
  | string
  | undefined;

let initialized = false;

export function initAnalytics(): void {
  if (initialized || !measurementId || measurementId === 'G-XXXXXXXXXX') {
    return;
  }
  initialized = true;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // gtag.js requires the native Arguments object rather than a plain Array
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  };

  window.gtag('js', new Date());
  window.gtag('config', measurementId, {
    send_page_view: true,
  });

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(
    measurementId
  )}`;
  document.head.appendChild(script);
}

export function trackEvent(
  eventName: 'upload_photo' | 'delete_photo' | 'sign_in_entra' | 'view_photo',
  params?: Record<string, string | number>
): void {
  if (typeof window.gtag === 'function') {
    window.gtag('event', eventName, params ?? {});
  } else {
    console.debug('[GA4 disabled/placeholder]', eventName, params);
  }
}
