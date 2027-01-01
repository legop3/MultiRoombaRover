// Configuration Layers
// Purpose: Tracks nesting depth so each level of the form gets its own colour.
import { createContext, useContext } from 'react';

/*
  Structural colors repeat only after six levels, which is deeper than the
  current configuration document but remains safe for future service-owned
  schemas. Depth is carried through React context because RJSF's array-item
  template does not receive a field path; context keeps objects, arrays, and
  array items in one generic hierarchy without attaching UI metadata to the
  server's schema.
*/
const CONFIGURATION_LAYER_COLORS = [
  // Alternating warm and cool hues keep adjacent structural levels distinct
  // even after CardFrame applies its intentionally subtle translucent tint.
  '#0ea5e9', // blue
  '#f97316', // orange
  '#22c55e', // green
  '#a855f7', // purple
  '#ef4444', // red
  '#eab308', // yellow
];

export const ConfigurationLayerDepthContext = createContext(0);

export function useConfigurationLayer() {
  const depth = useContext(ConfigurationLayerDepthContext);
  return {
    color: CONFIGURATION_LAYER_COLORS[depth % CONFIGURATION_LAYER_COLORS.length],
    depth,
  };
}
