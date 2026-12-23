import { InvalidRequestError } from '@plansays/engine';
import { checkArgs } from './schema.js';
import type { JsonSchema } from './schema.js';

const schema: JsonSchema = {
  type: 'object',
  properties: {
    days: { type: 'integer', minimum: 1, maximum: 14 },
    mode: { type: 'string', enum: ['easy', 'hard'] },
    flag: { type: 'boolean' },
    ids: { type: 'array', items: { type: 'string' } },
    name: { type: 'string', minLength: 1, maxLength: 3 },
  },
  required: ['days'],
  additionalProperties: false,
};

const fails = (args: unknown): InvalidRequestError => {
  try {
    checkArgs(schema, args);
  } catch (e) {
    if (e instanceof InvalidRequestError) return e;
    throw e;
  }
  throw new Error('expected checkArgs to throw');
};

describe('checkArgs', () => {
  it('returns valid arguments unchanged', () => {
    expect(checkArgs(schema, { days: 3, mode: 'easy', ids: ['a'] })).toEqual({
      days: 3,
      mode: 'easy',
      ids: ['a'],
    });
  });

  it('rejects unknown arguments, naming the field', () => {
    expect(fails({ days: 3, extra: 1 }).field).toBe('extra');
  });

  it('rejects argument names inherited from Object.prototype', () => {
    expect(fails({ days: 3, constructor: 1 }).field).toBe('constructor');
    expect(fails({ days: 3, toString: 1 }).field).toBe('toString');
    expect(fails(JSON.parse('{"days": 3, "__proto__": {}}')).field).toBe('__proto__');
  });

  it('rejects a missing required field and a number out of range', () => {
    expect(fails({}).field).toBe('days');
    expect(fails({ days: 15 }).field).toBe('days');
    expect(fails({ days: 0 }).field).toBe('days');
  });

  it('rejects a wrong type, a fraction for an integer and a value not in the enum', () => {
    expect(fails({ days: '3' }).field).toBe('days');
    expect(fails({ days: 2.5 }).field).toBe('days');
    expect(fails({ days: 3, mode: 'fast' }).field).toBe('mode');
    expect(fails({ days: 3, flag: 'yes' }).field).toBe('flag');
  });

  it('rejects text shorter or longer than allowed', () => {
    expect(fails({ days: 1, name: '' })).toMatchObject({
      field: 'name',
      message: 'must be at least 1 characters',
    });
    expect(fails({ days: 1, name: 'abcd' })).toMatchObject({
      field: 'name',
      message: 'must be at most 3 characters',
    });
  });

  it('names the element of a bad array', () => {
    expect(fails({ days: 3, ids: ['a', 2] }).field).toBe('ids[1]');
  });

  it('rejects arguments that are not an object', () => {
    expect(fails(null).field).toBe('arguments');
    expect(fails([]).field).toBe('arguments');
  });
});
