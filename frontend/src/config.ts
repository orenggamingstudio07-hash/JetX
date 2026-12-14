function isPrivateLanHost(hostname: string): boolean {
  return (
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname) ||
    hostname.endsWith('.local')
  );
}

function resolveUrl(raw: string | undefined, fallback: string): string {
  const value = (raw && raw.trim()) || fallback;
  if (typeof window === 'undefined') return value;

  try {
    const u = new URL(value);
    const pageHost = window.location.hostname;
    if (
      isPrivateLanHost(pageHost) &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
    ) {
      u.hostname = pageHost;
    }
    return u.toString().replace(/\/$/, '');
  } catch {
    return value.replace(/\/$/, '');
  }
}

export const API_BASE = resolveUrl(
  import.meta.env.VITE_API_BASE as string | undefined,
  'http://localhost:5000'
);

export const SOCKET_SERVER = resolveUrl(
  import.meta.env.VITE_SOCKET_URL as string | undefined,
  'http://localhost:5001'
);

export function currencySymbol(currency?: string): string {
  switch ((currency || 'INR').toUpperCase()) {
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'INR':
    default:
      return '₹';
  }
}

export function formatMoney(amount: number, currency?: string, decimals = 2): string {
  const sym = currencySymbol(currency);
  const val = Number.isFinite(amount) ? amount : 0;
  return `${sym}${val.toFixed(decimals)}`;
}
