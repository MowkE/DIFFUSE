# DIFFUSE

How random motion becomes law, and how diffusion plus chemistry paints living things.

**Live: [mowke.github.io/DIFFUSE](https://mowke.github.io/DIFFUSE/)**

In 1905 Einstein argued that the jitter of grains in water was atoms voting, and measuring that jitter is what finally settled whether atoms exist. In 1952 Alan Turing proposed that two chemicals arguing while they spread could decide where a leopard gets its spots, a decade before biology could name a single one of his morphogens. The two claims share a spine: put randomness in a dish, wait, and law comes out.

This site is three such dishes. The code moves dots, relaxes a gradient, and ping-pongs a shader. It is never told Fick's laws, the gradient length scale, or the pattern wavelength. Those get measured off the running dish and printed beside what theory predicts, and either the columns agree or the receipt says so. No libraries, no build step; plain ES modules, canvas 2D, and one WebGL2 fragment shader.

## 01 WALK, where the law comes from

A few thousand walkers stumble out of a point release, each taking fixed-length steps in random directions. That is the entire program. The mean squared displacement still grows as a ruler-straight line, the fitted slope hands back a diffusion coefficient within a fraction of a percent of D = L&sup2;r/4, and the position histogram melts into the Gaussian that Fick's second law demands. Nobody told the walkers. They write the law anyway.

![Specimen 01, the random walk dish](shots/walk.png)

## 02 MORPHOGEN, where the gradient becomes anatomy

A stand-in embryo, 200 cells long. A morphogen source is clamped at the head end, decay eats it everywhere, and the steady profile falls off with length scale lambda = sqrt(D/k). Cells read their address off the concentration: above one threshold you are head, above a lower one thorax, otherwise tail. This is Wolpert's French flag model, the working theory of how one gradient hands out a coordinate system. Drag the sliders and the anatomy slides to exactly the address theory books for it.

![Specimen 02, the morphogen gradient](shots/morphogen.png)

## 03 TURING, where chemistry picks the pattern

Gray-Scott reaction-diffusion on a 256 by 256 grid, running as a WebGL2 fragment shader ping-ponging between float textures, with a CPU fallback for hardware that refuses. One chemical feeds, one eats, they spread at different speeds, and uniform gray tears itself into leopard spots, zebrafish stripes, brain coral, or endlessly dividing cells depending on two numbers. Paint a wound with the mouse and it heals at the same spacing, because the wavelength is chemistry's choice, not the cursor's. The four presets were found by numerically scanning the dispersion relation, not copied from folklore.

![Specimen 03, Gray-Scott stripes](shots/turing.png)

## The receipts

House rule for this whole family of visualizers: every number on screen is measured from the running simulation, and the measurement path never contains the expected answer. The same measurement code runs headless in `node tests/receipts.test.mjs`, which exits nonzero if any receipt drifts out of tolerance.

| Receipt | Measured | Predicted | Off by |
| --- | --- | --- | --- |
| WALK: D from the MSD slope | 202.83 px&sup2;/s | 202.50 px&sup2;/s (L&sup2;r/4) | 0.2% |
| MORPHOGEN: lambda from the profile fit | 40.12 cells | 40.00 cells (sqrt(D/k)) | 0.3% |
| MORPHOGEN: head/thorax boundary | 64.43 cells | 64.42 cells | 0.0% |
| TURING leopard: wavelength | 8.09 cells | 9.04 cells | 10.6% |
| TURING zebrafish: wavelength | 8.04 cells | 8.72 cells | 7.8% |
| TURING coral: wavelength | 10.10 cells | 10.05 cells | 0.5% |
| TURING mitosis: wavelength | 7.07 cells | 7.93 cells | 10.9% |

The Turing rows deserve their footnote. Linear stability analysis predicts which wavelength grows fastest from small noise, but once spots go nonlinear they renegotiate their spacing a little. Ten percent in the spot regimes is the physics being honest, not the measurement being sloppy; the stripe and pore regimes sit much closer to the linear answer.

## How the math works

**Random walks.** Each step of length L in a random direction adds L&sup2; to the expected squared displacement, so at r steps per second MSD(t) = L&sup2;rt. Set that against the diffusion law MSD = 4Dt in two dimensions and D = L&sup2;r/4 falls out. The site fits the MSD line by least squares and divides by four. That is the whole measurement.

**Gradients.** At steady state, diffusion in balances decay out: D c'' = kc, so the profile decays like exp(-x/lambda) with lambda = sqrt(D/k). Cells respond to fixed concentration thresholds, so one gradient carries a whole coordinate system. The fit avoids the source cell and the far wall, where the exact solution is a cosh rather than a pure exponential.

**Turing patterns.** Gray-Scott couples two chemicals: u feeds in at rate F and is consumed by u + 2v to 3v, while v dies at rate F + k. Linearize around the homogeneous state, subtract diffusion damping Dq&sup2; on the diagonal of the Jacobian, and every spatial frequency q gets a growth rate. If some band of q grows while q = 0 does not, uniform chemistry is unstable to patterned chemistry, and the fastest grower sets the spacing. The site scans that dispersion relation for the chosen F, k, Du, Dv and separately measures the live field with a radial FFT. Neither side is told about the other.

## Running it

Static files, no build. Serve the folder and open it:

```
python3 -m http.server 8101
```

To check the receipts without a browser:

```
node tests/receipts.test.mjs
```

## Credits

Alan Turing, The Chemical Basis of Morphogenesis (1952), proposed reaction-diffusion patterning a decade before molecular biology could check him. Gray and Scott (1984) wrote down the reaction in dish 03 and Pearson (1993) mapped its zoo. Lewis Wolpert (1969) raised the French flag in dish 02. Sibling instruments: HYPERSHAPE, VALENCE, LUMA, APSIS, GOLDILOCKS, QUASI. Built by Samahith Thellakal.
