export type BusinessTemplateKey =
  | 'cafe-restaurant'
  | 'retail-grocery'
  | 'barbershop-salon'
  | 'fashion-clothing'
  | 'workshop-repair'
  | 'distributor-warehouse'
  | 'custom';

export interface BusinessModuleDefinition {
  key: string;
  label: string;
  dependencies: readonly string[];
  optional: boolean;
}

export const businessModules: readonly BusinessModuleDefinition[] = [
  { key: 'identity', label: 'Identity and access', dependencies: [], optional: false },
  { key: 'dashboard', label: 'Dashboard', dependencies: ['identity'], optional: false },
  { key: 'catalog', label: 'Product and service catalog', dependencies: ['identity'], optional: false },
  { key: 'sales', label: 'POS and sales', dependencies: ['catalog'], optional: true },
  { key: 'inventory', label: 'Inventory and warehouse', dependencies: ['catalog'], optional: true },
  { key: 'purchasing', label: 'Purchasing', dependencies: ['inventory'], optional: true },
  { key: 'accounting', label: 'Accounting', dependencies: ['sales'], optional: true },
  { key: 'employees', label: 'Employees and permissions', dependencies: ['identity'], optional: true },
  { key: 'customers', label: 'Customer management', dependencies: ['sales'], optional: true },
  { key: 'reporting', label: 'Reporting and analytics', dependencies: ['sales'], optional: true },
] as const;

export interface BusinessTemplate {
  key: BusinessTemplateKey;
  name: string;
  modules: readonly string[];
}

export const businessTemplates: readonly BusinessTemplate[] = [
  { key: 'cafe-restaurant', name: 'Cafe and Restaurant', modules: ['sales', 'inventory', 'purchasing', 'accounting', 'employees', 'customers', 'reporting'] },
  { key: 'retail-grocery', name: 'Retail and Grocery', modules: ['sales', 'inventory', 'purchasing', 'accounting', 'employees', 'customers', 'reporting'] },
  { key: 'barbershop-salon', name: 'Barbershop and Salon', modules: ['sales', 'employees', 'customers', 'accounting', 'reporting'] },
  { key: 'fashion-clothing', name: 'Fashion and Clothing', modules: ['sales', 'inventory', 'purchasing', 'accounting', 'customers', 'reporting'] },
  { key: 'workshop-repair', name: 'Workshop and Repair', modules: ['sales', 'inventory', 'purchasing', 'accounting', 'customers', 'reporting'] },
  { key: 'distributor-warehouse', name: 'Distributor and Warehouse', modules: ['sales', 'inventory', 'purchasing', 'accounting', 'employees', 'reporting'] },
  { key: 'custom', name: 'Custom Business', modules: [] },
] as const;

export class InvalidModuleSelectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidModuleSelectionError';
  }
}

/** Resolve and validate module dependencies before persisting a tenant configuration. */
export function resolveModuleSelection(selectedKeys: readonly string[]): string[] {
  const definitions = new Map(businessModules.map((module) => [module.key, module]));
  const resolved = new Set<string>();
  const visiting = new Set<string>();

  function visit(key: string): void {
    const module = definitions.get(key);
    if (!module) throw new InvalidModuleSelectionError(`Unknown module: ${key}`);
    if (resolved.has(key)) return;
    if (visiting.has(key)) throw new InvalidModuleSelectionError(`Module dependency cycle at: ${key}`);
    visiting.add(key);
    for (const dependency of module.dependencies) visit(dependency);
    visiting.delete(key);
    resolved.add(key);
  }

  for (const key of selectedKeys) visit(key);
  return [...resolved];
}

export function modulesForTemplate(templateKey: BusinessTemplateKey): string[] {
  const template = businessTemplates.find(({ key }) => key === templateKey);
  if (!template) throw new InvalidModuleSelectionError(`Unknown business template: ${templateKey}`);
  return resolveModuleSelection(template.modules);
}
