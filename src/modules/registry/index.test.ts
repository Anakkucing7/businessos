import { describe, expect, it } from 'vitest';
import { modulesForTemplate, resolveModuleSelection } from './index';

describe('business template module registry', () => {
  it('adds dependencies required by a selected module', () => {
    expect(resolveModuleSelection(['purchasing'])).toEqual(['identity', 'catalog', 'inventory', 'purchasing']);
  });

  it('resolves the cafe template without duplicate modules', () => {
    const modules = modulesForTemplate('cafe-restaurant');
    expect(modules).toContain('accounting');
    expect(new Set(modules).size).toBe(modules.length);
  });

  it('rejects unknown module keys', () => {
    expect(() => resolveModuleSelection(['unlisted'])).toThrow('Unknown module: unlisted');
  });
});
