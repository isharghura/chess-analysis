import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'

/** With `repeat`, holding the button keeps stepping (after a short pause), like holding an arrow key. */
export function NavButton(props: { icon: LucideIcon; title: string; onClick: () => void; repeat?: boolean }) {
  const onClick = useRef(props.onClick)
  useEffect(() => {
    onClick.current = props.onClick
  })
  const timer = useRef<{ delay?: ReturnType<typeof setTimeout>; tick?: ReturnType<typeof setInterval>; fired: boolean }>({ fired: false })
  const stop = () => {
    clearTimeout(timer.current.delay)
    clearInterval(timer.current.tick)
  }
  useEffect(() => stop, [])
  const Icon = props.icon
  return (
    <button
      className="btn-ghost h-11 flex-1 select-none sm:h-10 sm:w-14 sm:flex-none"
      title={props.title}
      aria-label={props.title}
      onPointerDown={(e) => {
        if (!props.repeat || e.button !== 0) return
        stop()
        timer.current.fired = false
        timer.current.delay = setTimeout(() => {
          timer.current.fired = true
          onClick.current()
          timer.current.tick = setInterval(() => onClick.current(), 110)
        }, 350)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => props.repeat && e.preventDefault()}
      onClick={() => {
        // A hold already stepped; the click that ends it shouldn't step once more.
        if (timer.current.fired) timer.current.fired = false
        else props.onClick()
      }}
    >
      <Icon size={22} aria-hidden />
    </button>
  )
}
