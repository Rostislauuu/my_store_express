import { useEffect, useRef, useState } from "react"

type HoldCountdownProps = {
  /** ISO timestamp from the server. */
  expiresAt: string
  /** ISO timestamp from the same server response as `expiresAt`. */
  serverNow: string
  onExpire?: () => void
}

function formatRemaining(remainingMs: number) {
  const totalSeconds = Math.ceil(remainingMs / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, "0")}`
}

function Ticker({ expiresAt, serverNow, onExpire }: HoldCountdownProps) {
  // The browser clock only measures elapsed time. The duration comes from the
  // server's two timestamps, so a wrong browser clock can't change it.
  const durationMs = Date.parse(expiresAt) - Date.parse(serverNow)
  const [startedAt] = useState(() => Date.now())
  const [now, setNow] = useState(startedAt)

  const remainingMs = Math.max(durationMs - (now - startedAt), 0)
  const expired = remainingMs === 0

  const onExpireRef = useRef(onExpire)
  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  useEffect(() => {
    if (expired) {
      onExpireRef.current?.()
      return
    }
    const interval = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(interval)
  }, [expired])

  return (
    <span role="timer" className="font-medium tabular-nums">
      {expired ? "Hold expired" : `Held for ${formatRemaining(remainingMs)}`}
    </span>
  )
}

export function HoldCountdown(props: HoldCountdownProps) {
  // A new hold restarts the countdown from fresh server timestamps.
  return <Ticker key={`${props.expiresAt}|${props.serverNow}`} {...props} />
}
