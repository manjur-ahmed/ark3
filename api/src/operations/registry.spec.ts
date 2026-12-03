import { hydrateCustomOperation, nestedUnderField, outputJsonSchema, validateCustomOperation } from './registry';
import type { CustomOperationRow } from './registry';

// An AI-designed contract seen in practice: a list, plus a field nested under that list.
const sizes: CustomOperationRow = {
  slug: 'vinted.get_sizes',
  version: '1.0',
  title: 'Get sizes',
  function_slug: 'get_sizes',
  input: [{ name: 'country', description: 'Vinted site', example: 'fr', required: true }],
  output: [
    {
      path: 'size_groups',
      type: 'list',
      required: true,
      description: 'Size groups',
      itemFields: [{ path: 'id', type: 'string', required: true, description: 'Group id' }],
    },
    {
      path: 'size_groups.sizes',
      type: 'list',
      required: false,
      description: 'Sizes in a group',
      itemFields: [{ path: 'id', type: 'string', required: false, description: 'Size id' }],
    },
  ],
};

describe('contracts with a field nested under another field', () => {
  it('detects the nested field', () => {
    expect(nestedUnderField('size_groups.sizes', sizes.output)).toBe(true);
    expect(nestedUnderField('size_groups', sizes.output)).toBe(false);
    expect(nestedUnderField('seller.username', [{ path: 'seller.username' }, { path: 'seller.id' }])).toBe(false);
  });

  it('is rejected when validating a new contract', () => {
    expect(validateCustomOperation(sizes)).toContain('output "size_groups.sizes" is nested under another field');
  });

  it("doesn't crash the output schema of an existing contract, and leaves the nested field out", () => {
    const schema = outputJsonSchema(hydrateCustomOperation(sizes)) as { properties: Record<string, { type: unknown }> };
    expect(Object.keys(schema.properties)).toEqual(['size_groups']);
    expect(schema.properties.size_groups.type).toBe('array');
  });
});
