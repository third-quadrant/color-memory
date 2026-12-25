// Shared game rules live next to browser-only record helpers; the Worker never calls those.
declare const localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void };
