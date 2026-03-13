/**
 * Convert a Neo4j integer (or plain number) to a JavaScript number.
 * Neo4j returns integers as objects with a `.toNumber()` method when
 * the value exceeds the safe JS integer range.
 */
export function toJsNumber(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "object" && value !== null && "toNumber" in value) {
    return (value as { toNumber(): number }).toNumber();
  }
  return Number(value);
}
