import type { ScaffoldConfig, ScaffoldSystem } from '../domain/types';

/** Available scaffold systems. Add further systems here; field/deck lengths in cm. */
export const SYSTEMS: ScaffoldSystem[] = [
  {
    id: 'standard',
    name: 'Standard-Rahmengerüst',
    fieldLengths: [73, 109, 157, 207, 257, 307],
    deckWidths: [73, 109],
  },
];

/** Default planning configuration. */
export const DEFAULT_CONFIG: ScaffoldConfig = {
  systemId: 'standard',
  deckWidth: 73,
  wallGap: 20,
  maxOverhang: 50,
  height: 600,
};
