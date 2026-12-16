// The Plan menu of the streaming demos (range.html and dandi-demo).
import {
  BUDGET_PLANS,
  type BudgetPlan,
  type BudgetPlanName,
  slicesFloorLevel,
} from '@niivue/niivue'

const MiB = 1024 * 1024
// For the plans without a floor of their own. On WebGPU it stays below the
// demos' residency cap, so no planned brick evicts.
const BRICK_BUDGET_BYTES = 2048 * MiB
// Each slices entry has its own GPU budget: the floor (up to 8 B/voxel: 128 MiB
// at 256^3, 432 at 384^3, 1 GiB at 512^3) plus bricks for the 2D slices.
const SLICES: Record<string, { floorMaxEdge: number; budgetBytes: number }> = {
  'slices-256': { floorMaxEdge: 256, budgetBytes: 192 * MiB },
  'slices-384': { floorMaxEdge: 384, budgetBytes: 640 * MiB },
  'slices-512': { floorMaxEdge: 512, budgetBytes: 1536 * MiB },
}

export function isSlicesPlan(value: string): boolean {
  return value in SLICES
}

/**
 * The plan object core resolves for a menu value. The GPU budget travels with
 * it: an individual budgetBytes option would override every plan's.
 */
export function planSpec(value: string): BudgetPlan {
  return isSlicesPlan(value)
    ? { ...BUDGET_PLANS.slices, ...SLICES[value] }
    : {
        ...BUDGET_PLANS[value as BudgetPlanName],
        budgetBytes: BRICK_BUDGET_BYTES,
      }
}

/**
 * Offer each slices entry only when core can build its floor: a pyramid level
 * with no edge over its floorMaxEdge (and fitting the budget), floor on. Call
 * before each load: selects `wanted`, or focus when the source cannot use it,
 * and returns why ('' when it can).
 */
export function syncPlanMenu(
  menu: HTMLSelectElement,
  levels: readonly { shape: readonly number[] }[],
  wanted: string,
  hasFloor = true,
): string {
  const shapes = levels.map((l) => l.shape)
  const coarsest = shapes[shapes.length - 1].join(' x ')
  let wantedRefusal = ''
  for (const option of menu.options) {
    const slices = SLICES[option.value]
    if (!slices) continue
    let refusal = ''
    if (!hasFloor)
      refusal = 'slices needs the coarse floor (?nofloor turns it off)'
    else if (
      slicesFloorLevel(shapes, slices.floorMaxEdge, slices.budgetBytes) === null
    )
      refusal = `slices needs a level no larger than ${slices.floorMaxEdge} on any axis; the coarsest is ${coarsest}`
    option.disabled = refusal !== ''
    option.title = refusal
    if (option.value === wanted) wantedRefusal = refusal
  }
  menu.value = wantedRefusal ? 'focus' : wanted
  return wantedRefusal
}
