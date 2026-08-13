# DIFFUSE

How random motion becomes law, and how diffusion plus chemistry paints living things.

Three simulations in three petri dishes, live at **https://mowke.github.io/DIFFUSE/**. Plain ES modules, canvas 2D, and one WebGL2 fragment shader. No libraries, no build step, no dependencies. Part of a family of physics visualizers (HYPERSHAPE, VALENCE, APSIS, GOLDILOCKS, LUMA) that all follow the same house rule: every number on screen is measured from the running simulation and printed next to the value theory predicts. The code never hardcodes the expected answer into the measurement path.

## The three dishes

**01 WALK.** A few thousand walkers take fixed-length steps in random directions from a point release. The code only moves dots; Fick's laws are nowhere in it. The mean squared displacement grows as a straight line whose fitted slope hands back the diffusion coefficient, and the position histogram settles onto the Gaussian that Fick's second law predicts, drawn as a dashed overlay. Receipt: D measured from the MSD slope against D = L&sup2;r/4 implied by the step length and step rate.

**02 MORPHOGEN.** A stand-in embryo, 200 cells long. A morphogen source is clamped at the left rim, decays everywhere at rate k, and diffuses with coefficient D. The steady profile is exponential with length scale lambda = sqrt(D/k), and the French flag model (Wolpert 1969) turns it into anatomy: bands appear where concentration crosses fixed thresholds, head then thorax then tail. Move the sliders and the bands slide to their new addresses. Receipts: lambda fitted from the live profile against sqrt(D/k), and the measured head/thorax boundary against the crossing that theory places.

**03 TURING.** Gray-Scott reaction-diffusion on a 256 by 256 grid, ping-ponging between two float textures in a WebGL2 fragment shader, with a CPU typed-array fallback when float render targets are missing. Four presets (leopard, zebrafish, coral, mitosis) land in regimes found by numerically scanning the dispersion relation, not by copying folklore parameters. Paint disturbances with the mouse and watch them digest back to the house wavelength. Receipt: the dominant wavelength from a radial FFT of the live field against the fastest-growing mode of the linearized system, computed from the Jacobian at runtime.

## Receipts

Numbers below are from `node tests/receipts.test.mjs`, which runs the same measurement code the site uses, headless. The suite exits nonzero if any receipt drifts outside tolerance.

| Receipt | Measured | Predicted | Off by |
| --- | --- | --- | --- |
| WALK: D from MSD slope | 202.83 px&sup2;/s | 202.50 px&sup2;/s (L&sup2;r/4) | 0.2% |
| MORPHOGEN: lambda from profile fit | 40.12 cells | 40.00 cells (sqrt(D/k)) | 0.3% |
| MORPHOGEN: head/thorax boundary | 64.43 cells | 64.42 cells | 0.0% |
| TURING leopard: pattern wavelength | 8.09 cells | 9.04 cells | 10.6% |
| TURING zebrafish: pattern wavelength | 8.04 cells | 8.72 cells | 7.8% |
| TURING coral: pattern wavelength | 10.10 cells | 10.05 cells | 0.5% |
| TURING mitosis: pattern wavelength | 7.07 cells | 7.93 cells | 10.9% |

The Turing rows deserve a footnote: linear stability analysis predicts the wavelength that grows fastest from small noise, but once spots go nonlinear they negotiate their spacing a little. A 10 percent shift in spot regimes is the physics being honest, not the measurement being sloppy. The stripe and pore regimes sit much closer to the linear answer.

## How the math works

**Random walks.** Each step of length L in a random direction adds L&sup2; to the expected squared displacement. At r steps per second, MSD(t) = L&sup2;rt. Comparing with the diffusion law MSD = 4Dt in two dimensions gives D = L&sup2;r/4. The site fits the MSD line by least squares and divides by 4; that is the whole measurement.

**Gradients.** At steady state, diffusion in equals decay out: D c'' = kc. The solution decays like exp(-x/lambda) with lambda = sqrt(D/k). Cells that respond above or below fixed concentration thresholds get different fates, so the same gradient carries a coordinate system. The fit avoids the source cell and the far wall, where the exact solution is a cosh rather than a pure exponential.

**Turing patterns.** Gray-Scott couples two chemicals: u feeds in at rate F and is eaten by the reaction u + 2v to 3v, while v decays at rate F + k. Linearize around the patterned homogeneous state, add diffusion damping of -Dq&sup2; on the diagonal of the Jacobian, and each spatial frequency q gets a growth rate. If some band of q grows while q = 0 does not, uniform chemistry is unstable to patterned chemistry and the fastest-growing q sets the spacing. The site scans that dispersion relation numerically for the chosen F, k, Du, Dv, and separately measures the pattern with a radial FFT. Neither side is told about the other.

## Screenshots

![Specimen 01, the random walk dish](shots/walk.png)

![Specimen 02, the morphogen gradient](shots/morphogen.png)

![Specimen 03, Gray-Scott stripes](shots/turing.png)

## Running it

Any static server works:

```
python3 -m http.server 8101
```

then open http://localhost:8101/. To verify the receipts without a browser:

```
node tests/receipts.test.mjs
```

## Credits

Alan Turing, "The Chemical Basis of Morphogenesis" (1952), proposed reaction-diffusion patterning a decade before molecular biology could check. Gray and Scott (1984) wrote down the reaction used in tab 03, and Pearson (1993) mapped its zoo of patterns. Lewis Wolpert (1969) framed the French flag model in tab 02. Built by Samahith Thellakal.
