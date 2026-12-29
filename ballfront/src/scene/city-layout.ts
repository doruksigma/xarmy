import { world } from '../atlas'

// Keep the same street positions at every detail level. The world atlas has
// much tighter coastlines, so leave more space between neighbouring towns.
export const cityScale = world ? 0.76 : 1
export const cityStreets = world
  ? {
      capital: [[-0.16, 0.1], [0.1, -0.13], [0.16, 0.16]],
      town: [[-0.14, 0.06], [0.14, -0.04]],
    }
  : {
      capital: [[-0.252, 0.015], [0.237, -0.076], [0, -0.09], [-0.153, 0.264], [0.143, 0.224]],
      town: [[-0.168, 0.083], [0.125, 0.12], [0.097, -0.148]],
    }
