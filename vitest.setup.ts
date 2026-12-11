import { expect, afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

// Use in-memory storage when Node exposes an unavailable localStorage global.
if (!globalThis.localStorage) {
  vi.stubGlobal("localStorage", (() => {
    const values = new Map<string, string>();
    return {
      get length() { return values.size; },
      key: (i: number) => Array.from(values.keys())[i] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, String(value)); },
      removeItem: (key: string) => { values.delete(key); },
      clear: () => values.clear(),
    } satisfies Storage;
  })());
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});
