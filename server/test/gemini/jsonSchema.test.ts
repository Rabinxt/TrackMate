import { describe, expect, it } from 'vitest';
import { IntakeOutputSchema, OutlineOutputSchema, TaskBatchOutputSchema } from '@trackmate/shared';
import { toGeminiSchema } from '../../src/services/gemini/jsonSchema.js';

const STRIPPED = [
  '$schema',
  'pattern',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'minItems',
  'maxItems',
];

describe('toGeminiSchema', () => {
  it.each([
    ['intake', IntakeOutputSchema],
    ['outline', OutlineOutputSchema],
    ['task batch', TaskBatchOutputSchema],
  ])('%s: keeps the shape, strips decoder-heavy constraints', (_name, schema) => {
    const js = toGeminiSchema(schema);
    const text = JSON.stringify(js);
    for (const k of STRIPPED) expect(text).not.toContain(`"${k}"`);
    expect(js).toMatchObject({ type: 'object' });
    expect(text).toContain('"enum"');
    expect(text).toContain('"required"');
    expect(text).toContain('"description"');
  });

  it('keeps nullable fields as anyOf with null', () => {
    const js = toGeminiSchema(OutlineOutputSchema) as { properties: Record<string, unknown> };
    expect(js.properties.durationWeeks).toMatchObject({
      anyOf: [{ type: 'integer' }, { type: 'null' }],
    });
  });

  it('does not strip properties whose names match a stripped keyword', async () => {
    const { z } = await import('zod');
    const js = toGeminiSchema(z.object({ maximum: z.number().max(3), pattern: z.string() })) as {
      properties: Record<string, unknown>;
    };
    expect(Object.keys(js.properties)).toEqual(['maximum', 'pattern']);
    expect(js.properties.maximum).toEqual({ type: 'number' });
  });
});
