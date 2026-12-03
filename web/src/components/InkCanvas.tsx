import { useCallback, useEffect, useRef } from 'react'

export interface InkStroke {
  points: Array<[number, number]>
  width: number
}

interface InkCanvasProps {
  pageKey: string
  strokes: InkStroke[]
  tool: 'pen' | 'eraser'
  onChange: (strokes: InkStroke[]) => void
  ariaLabel: string
}

const INK = '#d21f3c'

export function InkCanvas({ pageKey, strokes, tool, onChange, ariaLabel }: InkCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef<InkStroke | null>(null)
  const strokesRef = useRef(strokes)
  strokesRef.current = strokes

  const paint = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    const { width, height } = canvas
    context.clearRect(0, 0, width, height)
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.strokeStyle = INK
    for (const stroke of strokesRef.current) {
      if (!stroke.points.length) continue
      context.beginPath()
      context.lineWidth = stroke.width * width
      stroke.points.forEach(([x, y], position) => {
        if (position === 0) context.moveTo(x * width, y * height)
        else context.lineTo(x * width, y * height)
      })
      if (stroke.points.length === 1) {
        const [x, y] = stroke.points[0]
        context.lineTo(x * width + 0.1, y * height + 0.1)
      }
      context.stroke()
    }
    const active = drawing.current
    if (active && active.points.length) {
      context.save()
      context.beginPath()
      context.lineWidth = active.width * width
      active.points.forEach(([x, y], position) => {
        if (position === 0) context.moveTo(x * width, y * height)
        else context.lineTo(x * width, y * height)
      })
      context.stroke()
      context.restore()
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const resize = () => {
      const parent = canvas.parentElement
      if (!parent) return
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(parent.clientWidth * ratio)
      canvas.height = Math.round(parent.clientHeight * ratio)
      paint()
    }
    resize()
    const observer = new ResizeObserver(resize)
    if (canvas.parentElement) observer.observe(canvas.parentElement)
    return () => observer.disconnect()
  }, [paint])

  useEffect(() => {
    paint()
  }, [paint, strokes])

  const pointFrom = (event: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect()
    return [
      Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    ]
  }

  const eraseAt = (point: [number, number]) => {
    const radius = 0.025
    const next = strokesRef.current.filter((stroke) => !stroke.points.some(([x, y]) => Math.hypot(x - point[0], y - point[1]) < radius))
    if (next.length !== strokesRef.current.length) onChange(next)
  }

  return (
    <canvas
      ref={canvasRef}
      data-page={pageKey}
      className={`ink-canvas ${tool === 'eraser' ? 'ink-eraser' : ''}`}
      aria-label={ariaLabel}
      role="img"
      onPointerDown={(event) => {
        if (event.button !== 0 && event.pointerType === 'mouse') return
        event.currentTarget.setPointerCapture(event.pointerId)
        const point = pointFrom(event)
        if (tool === 'eraser') {
          eraseAt(point)
          return
        }
        drawing.current = { points: [point], width: 0.0032 }
        paint()
      }}
      onPointerMove={(event) => {
        if (tool === 'eraser') {
          if (event.buttons === 1) eraseAt(pointFrom(event))
          return
        }
        const active = drawing.current
        if (!active) return
        active.points.push(pointFrom(event))
        paint()
      }}
      onPointerUp={() => {
        const active = drawing.current
        drawing.current = null
        if (active && active.points.length > 1) onChange([...strokesRef.current, active])
        else paint()
      }}
      onPointerCancel={() => {
        drawing.current = null
        paint()
      }}
    />
  )
}
