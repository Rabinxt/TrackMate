import { z } from 'zod';

const cache = new WeakMap<z.ZodType, Record<string, unknown>>();

/**
 * Keywords removed before sending a schema to Gemini. Every limit like these adds states to the
 * constrained decoder, and a complex schema is rejected with 400 "too many states for serving"
 * (seen in the Phase 2 spike). Zod and the semantic validator enforce all of them locally anyway,
 * so Gemini receives only the shape: types, properties, required, enums, nullable anyOf, items and descriptions.
 */
const STRIP = new Set([
  '$schema',
  'pattern',
  'format',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minItems',
  'maxItems',
]);

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (STRIP.has(k)) continue;
      // `properties` holds user-chosen field names; never strip those by name.
      out[k] = k === 'properties' ? cleanProperties(v) : clean(v);
    }
    return out;
  }
  return node;
}

function cleanProperties(props: unknown): unknown {
  if (!props || typeof props !== 'object') return props;
  return Object.fromEntries(Object.entries(props).map(([name, schema]) => [name, clean(schema)]));
}

/** Single source of truth: the Gemini response schema is derived from the Zod schema. */
export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  let js = cache.get(schema);
  if (!js) {
    js = clean(z.toJSONSchema(schema)) as Record<string, unknown>;
    cache.set(schema, js);
  }
  return js;
}
