/** Stock-aware engine API ("Lager"). */
export { fieldPartId, defaultInventory, addSystem, updateSystem, removeSystem, setStock, fieldStock } from './model';
export { simpleBom, checkStock } from './stock';
export { buildPlanWithStock } from './plan';
export { componentBom, activeBom, ensureComponentParts, setStockMode, endGuardCount } from './components';
export { componentPartId, COMPONENT_KINDS, decksPerField } from './catalog';
export { usesComponents, componentStock } from './model';
