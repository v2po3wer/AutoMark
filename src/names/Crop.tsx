import type { Box } from '../core/types'

export function Crop({ area, image }: { area: Box; image: string }) {
  const outer = Math.min(0.008, area.x, area.y, 1 - area.x - area.w, 1 - area.y - area.h)
  const w = area.w + outer * 2,
    h = area.h + outer * 2
  return (
    <div className="crop" style={{ aspectRatio: String((w * 210) / (h * 297)) }}>
      <img
        src={image}
        alt="Enlarged scan detail"
        style={{
          width: 100 / w + '%',
          left: (-(area.x - outer) * 100) / w + '%',
          top: (-(area.y - outer) * 100) / h + '%',
        }}
      />
    </div>
  )
}
