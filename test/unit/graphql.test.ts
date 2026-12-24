import { describe, expect, it } from 'vitest';
import { isReadOnlyGraphQL } from '../../src/browser/graphql.js';

describe('isReadOnlyGraphQL', () => {
  it.each([
    ['{"query":"query Products { products { id } }"}', true],
    ['{"query":"{ me { id } }"}', true],
    ['[{"query":"query A { a }"},{"query":"query B { b }"}]', true],
    ['{"query":"mutation Del { deleteUser(id: 1) }"}', false],
    ['{"query":"query A { a } mutation B { b }"}', false],
    ['{"query":"# c\\nsubscription S { s }"}', false],
    ['{"operationName":"X","extensions":{"persistedQuery":{"sha256Hash":"a"}}}', false],
    ['not json', false],
    [null, false],
  ])('%s → %s', (body, expected) => {
    expect(isReadOnlyGraphQL(body)).toBe(expected);
  });
});
