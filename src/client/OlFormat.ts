// OPENLINKD phase 2: class and finishing place on a history row.
export function olClassName(c: string): string {
  return c.charAt(0).toUpperCase() + c.slice(1);
}
export function olPlacement(n: number): string {
  const v = n % 100;
  const suf =
    v >= 11 && v <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${n % 10 > 3 ? "th" : suf}`;
}
