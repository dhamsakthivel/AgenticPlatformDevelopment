import type { Factor } from "./types";

export const AS_OF = "2026-12-09";

export function money(amount: number): string {
  return amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

export function prettyDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function daysUntil(iso: string, from = AS_OF): number {
  const start = Date.parse(`${from}T12:00:00Z`);
  const end = Date.parse(`${iso}T12:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function clampScore(value: number): number {
  return Math.max(5, Math.min(95, Math.round(value)));
}

export function scoreOf(factors: Factor[], resolved = false): number | null {
  if (factors.length === 0) return null;
  const sum = factors.reduce((total, factor) => {
    if (resolved && factor.resolvedPoints != null) return total + factor.resolvedPoints;
    return total + factor.points;
  }, 0);
  return clampScore(sum);
}

export function hasImprovement(factors: Factor[]): boolean {
  return factors.some((factor) => factor.resolvedPoints != null && factor.resolvedPoints !== factor.points);
}

export function fullName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`;
}
