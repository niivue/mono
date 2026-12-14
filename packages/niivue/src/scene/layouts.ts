interface CanvasPosition {
  top: string
  left: string
  width: string
  height: string
}

export type LayoutFunction = (
  containerElement: HTMLElement,
  index: number,
  total: number,
) => CanvasPosition

export interface LayoutConfig {
  slots: number
  label: string
  layoutFunction: LayoutFunction
}

const STEP_PCT: Record<number, number> = { 1: 100, 2: 50, 3: 33.333 }

function gridLayout(rows: number, cols: number): LayoutFunction {
  const rowStep = STEP_PCT[rows] ?? Math.round((100 / rows) * 1000) / 1000
  const colStep = STEP_PCT[cols] ?? Math.round((100 / cols) * 1000) / 1000
  const width = `${colStep}%`
  const height = `${rowStep}%`
  return (_containerElement, index) => {
    const row = cols === 1 ? index : Math.floor(index / cols)
    const col = rows === 1 ? index : index % cols
    return {
      top: rows === 1 ? '0' : `${row * rowStep}%`,
      left: cols === 1 ? '0' : `${col * colStep}%`,
      width,
      height,
    }
  }
}

export const layout1x1 = gridLayout(1, 1)
export const layout2x2 = gridLayout(2, 2)
export const layout1x2 = gridLayout(1, 2)
export const layout2x1 = gridLayout(2, 1)
export const layout1x3 = gridLayout(1, 3)
export const layout3x1 = gridLayout(3, 1)
export const layout3x3 = gridLayout(3, 3)

export const defaultLayouts: Record<string, LayoutConfig> = {
  '1x1': { slots: 1, label: '1x1', layoutFunction: layout1x1 },
  '1x2': { slots: 2, label: '1x2', layoutFunction: layout1x2 },
  '2x1': { slots: 2, label: '2x1', layoutFunction: layout2x1 },
  '1x3': { slots: 3, label: '1x3', layoutFunction: layout1x3 },
  '3x1': { slots: 3, label: '3x1', layoutFunction: layout3x1 },
  '2x2': { slots: 4, label: '2x2', layoutFunction: layout2x2 },
  '3x3': { slots: 9, label: '3x3', layoutFunction: layout3x3 },
}
