import type { JsonSchema } from '../contracts/tool.ts'

function typeOf(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number'
  return typeof value
}

function matchesType(value: unknown, expected: string): boolean {
  const actual = typeOf(value)
  if (expected === 'number') return actual === 'number' || actual === 'integer'
  return actual === expected
}

function validate(schema: JsonSchema, value: unknown, path: string, errors: string[]): void {
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!types.some((type) => matchesType(value, String(type)))) {
      errors.push(`${path}: expected ${types.join(' | ')}`)
      return
    }
  }
  if (schema.enum !== undefined) {
    const serialized = JSON.stringify(value)
    if (!schema.enum.some((candidate) => JSON.stringify(candidate) === serialized)) {
      errors.push(`${path}: value is not one of the allowed enum values`)
      return
    }
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    if (schema.required !== undefined) {
      for (const key of schema.required) {
        if (!(key in record)) errors.push(`${path}.${key}: is required`)
      }
    }
    if (schema.properties !== undefined) {
      for (const [key, child] of Object.entries(schema.properties)) {
        if (key in record) validate(child, record[key], `${path}.${key}`, errors)
      }
    }
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    value.forEach((item, index) => validate(schema.items as JsonSchema, item, `${path}[${index}]`, errors))
  }
}

/** Validate a JSON value against the supported subset of JSON Schema. */
export function validateArguments(schema: JsonSchema, value: unknown): string[] {
  const errors: string[] = []
  validate(schema, value, '$', errors)
  return errors
}
