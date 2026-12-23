import { InvalidRequestError } from '@plansays/engine';

export type JsonSchema = {
  type: 'object' | 'string' | 'number' | 'integer' | 'boolean' | 'array';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: false;
  items?: JsonSchema;
  enum?: readonly (string | number)[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function check(schema: JsonSchema, value: unknown, path: string): void {
  const fail = (message: string): never => {
    throw new InvalidRequestError(path, message);
  };
  switch (schema.type) {
    case 'object': {
      if (!isObject(value)) return fail('must be an object');
      for (const key of schema.required ?? []) {
        if (!Object.hasOwn(value, key) || value[key] === undefined) {
          throw new InvalidRequestError(
            path === 'arguments' ? key : `${path}.${key}`,
            'is required',
          );
        }
      }
      for (const [key, v] of Object.entries(value)) {
        const sub = Object.hasOwn(schema.properties ?? {}, key)
          ? schema.properties?.[key]
          : undefined;
        const subPath = path === 'arguments' ? key : `${path}.${key}`;
        if (!sub) {
          if (schema.additionalProperties === false) {
            throw new InvalidRequestError(subPath, 'is not an argument of this tool');
          }
        } else if (v !== undefined) check(sub, v, subPath);
      }
      return;
    }
    case 'array':
      if (!Array.isArray(value)) return fail('must be a list');
      if (schema.items) {
        const items = schema.items;
        value.forEach((v, i) => check(items, v, `${path}[${i}]`));
      }
      return;
    case 'string':
      if (typeof value !== 'string') return fail('must be text');
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        return fail(`must be at least ${schema.minLength} characters`);
      }
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        return fail(`must be at most ${schema.maxLength} characters`);
      }
      break;
    case 'boolean':
      if (typeof value !== 'boolean') return fail('must be true or false');
      return;
    case 'number':
    case 'integer':
      if (typeof value !== 'number' || !Number.isFinite(value)) return fail('must be a number');
      if (schema.type === 'integer' && !Number.isInteger(value))
        return fail('must be a whole number');
      if (schema.minimum !== undefined && value < schema.minimum) {
        return fail(`must be at least ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        return fail(`must be at most ${schema.maximum}`);
      }
      break;
  }
  if (schema.enum && !schema.enum.includes(value as string | number)) {
    fail(`must be one of: ${schema.enum.join(', ')}`);
  }
}

export function checkArgs(schema: JsonSchema, args: unknown): Record<string, unknown> {
  check(schema, args, 'arguments');
  return args as Record<string, unknown>;
}
