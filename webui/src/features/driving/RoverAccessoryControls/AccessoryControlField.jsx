// Accessory Control Field
// Purpose: Maps one firmware-advertised generic control to a compact rover-control surface.
// Scope: Owns browser-local input semantics; transport and device-specific behavior stay outside this file.
import SliderControl from './SliderControl.jsx';
import { MomentaryControl, ToggleControl } from './ButtonControls.jsx';
import { NumberControl, TextControl } from './TypedControls.jsx';

export default function AccessoryControlField(props) {
  switch (props.control?.type) {
    case 'slider':
      return <SliderControl {...props} />;
    case 'button':
      return props.control.mode === 'momentary'
        ? <MomentaryControl {...props} />
        : <ToggleControl {...props} />;
    case 'number':
      return <NumberControl {...props} />;
    case 'text':
      return <TextControl {...props} />;
    default:
      // roverd validates the four-type contract before publishing metadata.
      // Returning nothing remains a defensive boundary for stale servers.
      return null;
  }
}
