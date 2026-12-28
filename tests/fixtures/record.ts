// Legacy records and interrupted runs intentionally omit parts of the snapshot.
// Keep field names and values checked even for these incomplete test inputs.
type Fragment<T> = T extends readonly (infer Item)[]
  ? Fragment<Item>[]
  : T extends object
    ? { [K in keyof T]?: Fragment<T[K]> }
    : T;
export function incompleteRecord<T>(fields: Fragment<T>): T {
  return fields as T;
}
