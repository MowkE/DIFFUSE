// presets.js
// Gray-Scott presets for tab 03. Every preset was chosen by scanning the
// dispersion relation numerically and then running the simulation blind to
// check that the measured wavelength lands near the prediction. Dv varies
// per preset because pattern character depends on the diffusion contrast
// between inhibitor and activator; larger contrast, stronger instability.
// k stays below 1/16, the ceiling above which no patterned homogeneous
// state exists and linear analysis would have nothing to say.

export const GS = {
  n: 256,        // grid cells per side
  Du: 0.2097,    // inhibitor diffusion, grid units
  dt: 1.0,       // forward Euler step
};

export const PRESETS = [
  {
    id: 'leopard',
    name: 'leopard',
    F: 0.016, k: 0.040, Dv: GS.Du / 6,
    seed: 'noise',
    note: 'Turing proposed this mechanism in 1952, a decade before anyone '
      + 'found a morphogen. The spot spacing is chemistry’s choice, not the cat’s.',
  },
  {
    id: 'zebrafish',
    name: 'zebrafish',
    F: 0.017, k: 0.040, Dv: GS.Du / 6,
    seed: 'noise',
    note: 'One part in a thousand more feed turns spots into stripes. Real '
      + 'zebrafish stripes regrow at the same spacing after laser ablation, '
      + 'which is exactly how a Turing pattern behaves.',
  },
  {
    id: 'coral',
    name: 'coral',
    F: 0.041, k: 0.058, Dv: GS.Du / 3,
    seed: 'noise',
    note: 'A pore field like brain coral. Growth happens at the rim of the '
      + 'colony, but the mesh size is set by the reaction-diffusion balance.',
  },
  {
    id: 'mitosis',
    name: 'mitosis',
    F: 0.026, k: 0.048, Dv: GS.Du / 6,
    seed: 'spots',
    note: 'Three seeded spots stretch, pinch and divide like cells on agar '
      + 'until the dish is full at the preferred wavelength. Pearson '
      + 'catalogued this zoo in 1993.',
  },
];
