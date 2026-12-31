import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  Copy,
  Globe,
  Loader2,
  MapPin,
  MessageSquareText,
  Palette,
  RefreshCw,
  Sparkles,
  Square,
  Users,
} from 'lucide-react'
import { API_BASE_URL, cn } from '../lib/utils'
import { Badge } from './ui/Badge'
import { Button } from './ui/Button'
import { Card, CardContent } from './ui/Card'

const CUSTOM_EVENT_VALUE = '__custom__'

const REGEN_SUGGESTIONS = [
  'Make it shorter and punchier',
  'Hype it up more for 1st years',
  'Add urgency — limited seats / deadline soon',
  'Keep it clean and professional',
]

function renderWhatsAppInline(text) {
  // Renders native WhatsApp *bold* and _italic_ safely via React elements
  const parts = text.split(/(\*[^*\n]+\*|_[^_\n]+_)/g)
  return parts.map((part, idx) => {
    if (part.length > 2 && part.startsWith('*') && part.endsWith('*')) {
      return (
        <strong key={idx} className="font-bold text-foreground">
          {part.slice(1, -1)}
        </strong>
      )
    }
    if (part.length > 2 && part.startsWith('_') && part.endsWith('_')) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      )
    }
    return part
  })
}

export function SpamMaker() {
  // Catalog state loaded from backend
  const [sigs, setSigs] = useState([])
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState('')

  // Form state
  const [selectedSigId, setSelectedSigId] = useState('')
  const [selectedEventId, setSelectedEventId] = useState('')
  const [customEventName, setCustomEventName] = useState('')
  const [date, setDate] = useState('')
  const [location, setLocation] = useState('')
  const [eventType, setEventType] = useState('offline')
  const [prompt, setPrompt] = useState('')

  // Generation state
  const [isGenerating, setIsGenerating] = useState(false)
  const [isRegenerating, setIsRegenerating] = useState(false)
  const [isGeneratingPoster, setIsGeneratingPoster] = useState(false)
  const [spamText, setSpamText] = useState('')
  const [posterPrompt, setPosterPrompt] = useState('')
  const [regenPrompt, setRegenPrompt] = useState('')
  const [viewMode, setViewMode] = useState('formatted') // formatted | raw
  const [copiedKey, setCopiedKey] = useState('')
  const [notice, setNotice] = useState(null)

  const abortControllerRef = useRef(null)

  useEffect(() => {
    let active = true
    async function fetchCatalog() {
      setCatalogLoading(true)
      setCatalogError('')
      try {
        const res = await fetch(`${API_BASE_URL}/api/spam/events`)
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`)
        }
        const data = await res.json()
        const list = Array.isArray(data.sigs) ? data.sigs : []
        if (!active) return
        setSigs(list)
        if (list.length > 0) {
          const firstSig = list[0]
          setSelectedSigId(firstSig.id)
          if (firstSig.events?.length > 0) {
            setSelectedEventId(firstSig.events[0].id)
            setEventType(firstSig.events[0].defaultType || 'offline')
          }
        }
      } catch (err) {
        if (!active) return
        setCatalogError(
          `Could not load WebClub events from backend (${err.message}). Make sure the FastAPI server is running.`
        )
      } finally {
        if (active) setCatalogLoading(false)
      }
    }
    fetchCatalog()
    return () => {
      active = false
    }
  }, [])

  const activeSig = sigs.find((s) => s.id === selectedSigId) || null
  const activeEvents = activeSig?.events || []
  const isCustomEvent = selectedEventId === CUSTOM_EVENT_VALUE
  const activeEventObj = !isCustomEvent
    ? activeEvents.find((e) => e.id === selectedEventId) || null
    : null
  const effectiveEventName = isCustomEvent
    ? customEventName.trim()
    : activeEventObj?.name || ''

  function handleSigChange(sigId) {
    setSelectedSigId(sigId)
    const sig = sigs.find((s) => s.id === sigId)
    const firstEv = sig?.events?.[0]
    if (firstEv) {
      setSelectedEventId(firstEv.id)
      setEventType(firstEv.defaultType || 'offline')
    } else {
      setSelectedEventId(CUSTOM_EVENT_VALUE)
    }
    setCustomEventName('')
    setNotice(null)
  }

  function handleEventChange(eventId) {
    setSelectedEventId(eventId)
    if (eventId !== CUSTOM_EVENT_VALUE) {
      const ev = activeEvents.find((e) => e.id === eventId)
      if (ev?.defaultType) {
        setEventType(ev.defaultType)
      }
    }
    setNotice(null)
  }

  function buildPayload(extra = {}) {
    return {
      sig: selectedSigId,
      eventName: effectiveEventName,
      eventDescription: activeEventObj?.description || '',
      date: date.trim(),
      location: location.trim(),
      eventType,
      prompt: prompt.trim(),
      ...extra,
    }
  }

  function validateForm() {
    if (!selectedSigId) {
      setNotice({ tone: 'error', message: 'Please select a SIG or Club Event.' })
      return false
    }
    if (effectiveEventName.length < 2) {
      setNotice({
        tone: 'error',
        message: 'Please select an event or enter a custom event name.',
      })
      return false
    }
    if (date.trim().length < 2) {
      setNotice({
        tone: 'error',
        message: 'Please enter the event date (and time if available).',
      })
      document.getElementById('spam-date')?.focus()
      return false
    }
    if (location.trim().length < 2) {
      setNotice({
        tone: 'error',
        message:
          eventType === 'offline'
            ? 'Please enter the venue/location for this offline event.'
            : 'Please enter the platform or meeting link for this online event.',
      })
      document.getElementById('spam-location')?.focus()
      return false
    }
    return true
  }

  function handleStop() {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setIsGenerating(false)
    setIsRegenerating(false)
    setIsGeneratingPoster(false)
    setNotice({
      tone: 'info',
      message: 'Generation stopped. Any text streamed so far remains below.',
    })
  }

  async function streamSpam(payload, signal) {
    const response = await fetch(`${API_BASE_URL}/api/spam/generate-stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify(payload),
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(errorText || 'Failed to generate WhatsApp message.')
    }
    if (!response.body) {
      throw new Error('No response stream received from the server.')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let accumulated = ''

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      accumulated += decoder.decode(value, { stream: true })
      setSpamText(accumulated)
    }
    accumulated += decoder.decode()
    setSpamText(accumulated)
    return accumulated
  }

  async function requestPosterPrompt(payload, signal) {
    setIsGeneratingPoster(true)
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/spam/generate-poster-prompt`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify(payload),
        }
      )
      if (!response.ok) {
        const errorText = await response.text()
        throw new Error(errorText || 'Failed to generate poster prompt.')
      }
      const data = await response.json()
      setPosterPrompt(data.posterPrompt || '')
    } finally {
      setIsGeneratingPoster(false)
    }
  }

  async function handleGenerate(event) {
    event.preventDefault()
    if (!validateForm()) return

    const controller = new AbortController()
    abortControllerRef.current = controller

    setIsGenerating(true)
    setNotice(null)
    setSpamText('')
    setPosterPrompt('')

    setTimeout(() => {
      document
        .getElementById('spam-output')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 100)

    const payload = buildPayload()

    try {
      // Run streaming WhatsApp spam and poster prompt generation concurrently
      const [spamResult, posterResult] = await Promise.allSettled([
        streamSpam(payload, controller.signal),
        requestPosterPrompt(payload, controller.signal),
      ])

      if (controller.signal.aborted) return

      const spamFailed = spamResult.status === 'rejected'
      const posterFailed = posterResult.status === 'rejected'

      if (spamFailed && posterFailed) {
        setNotice({
          tone: 'error',
          message:
            spamResult.reason?.message ||
            'Unable to reach the WhatsApp Spam Maker backend.',
        })
      } else if (posterFailed) {
        setNotice({
          tone: 'error',
          message: `WhatsApp spam generated, but poster prompt failed: ${posterResult.reason?.message}`,
        })
      } else if (spamFailed) {
        setNotice({
          tone: 'error',
          message: `Poster prompt generated, but WhatsApp spam failed: ${spamResult.reason?.message}`,
        })
      } else {
        setNotice({
          tone: 'success',
          message: 'WhatsApp spam and Canva AI / ChatGPT poster prompt are ready.',
        })
      }
    } finally {
      abortControllerRef.current = null
      setIsGenerating(false)
    }
  }

  async function handleRegenerateSpam(event) {
    if (event) event.preventDefault()
    if (!validateForm()) return

    const customInstruction = regenPrompt.trim()
    if (!customInstruction) {
      setNotice({
        tone: 'error',
        message: 'Enter a custom prompt describing how you want to regenerate the spam.',
      })
      document.getElementById('spam-regen-prompt')?.focus()
      return
    }

    const controller = new AbortController()
    abortControllerRef.current = controller

    const previous = spamText
    setIsRegenerating(true)
    setNotice(null)
    setSpamText('')

    try {
      await streamSpam(
        buildPayload({
          prompt: customInstruction,
          previousSpam: previous,
        }),
        controller.signal
      )
      if (!controller.signal.aborted) {
        setNotice({
          tone: 'success',
          message: 'WhatsApp spam regenerated with your custom prompt.',
        })
      }
    } catch (err) {
      if (err.name === 'AbortError') return
      setSpamText(previous)
      setNotice({
        tone: 'error',
        message: err.message || 'Failed to regenerate WhatsApp spam.',
      })
    } finally {
      abortControllerRef.current = null
      setIsRegenerating(false)
    }
  }

  async function handleRegeneratePoster() {
    if (!validateForm()) return
    const controller = new AbortController()
    abortControllerRef.current = controller
    setNotice(null)
    try {
      await requestPosterPrompt(
        buildPayload({
          prompt: regenPrompt.trim() || prompt.trim(),
        }),
        controller.signal
      )
      if (!controller.signal.aborted) {
        setNotice({
          tone: 'success',
          message: 'Poster maker prompt regenerated.',
        })
      }
    } catch (err) {
      if (err.name === 'AbortError') return
      setNotice({
        tone: 'error',
        message: err.message || 'Failed to regenerate poster prompt.',
      })
    } finally {
      abortControllerRef.current = null
    }
  }

  async function handleCopy(text, key) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(''), 2000)
    } catch {
      // Clipboard blocked in insecure context
    }
  }

  const busy = isGenerating || isRegenerating
  const hasOutput =
    Boolean(spamText) || Boolean(posterPrompt) || busy || isGeneratingPoster

  return (
    <section
      id="whatsapp-spam"
      aria-label="WebClub WhatsApp Spam Maker"
      className="mt-14 scroll-mt-24"
    >
      {/* Section Header */}
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <Badge variant="brand" className="mb-3">
            <MessageSquareText className="h-3 w-3" aria-hidden="true" />
            WebClub NITK Publicity Desk
          </Badge>
          <h2 className="font-serif text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
            WhatsApp Spam &amp;{' '}
            <span className="italic text-brand">Poster Prompt Maker</span>
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            Pick a WebClub SIG (or Club-wide event), fill in the event logistics,
            and generate ready-to-forward WhatsApp copy plus a tailored Canva AI /
            ChatGPT poster prompt.
          </p>
        </div>
        <span className="hidden rounded-full border border-border bg-card px-3 py-1 font-mono text-[10.5px] font-medium text-muted-foreground sm:inline-flex">
          webclub.nitk.ac.in
        </span>
      </div>

      {/* Main Event Brief Card */}
      <Card className="overflow-hidden">
        <div className="flex items-start justify-between gap-4 border-b border-border bg-muted/25 px-6 py-5">
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-brand">
              Event Details
            </span>
            <h3 className="mt-1 font-serif text-2xl font-medium tracking-tight text-foreground">
              Configure your announcement
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Every message opens with{' '}
              <span className="font-medium text-foreground">
                Greetings from Web Enthusiasts’ Club ✨
              </span>
            </p>
          </div>
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-card text-brand shadow-xs">
            <Users className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
        </div>

        <CardContent className="p-6">
          {catalogError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{catalogError}</span>
            </div>
          )}

          <form onSubmit={handleGenerate} className="flex flex-col gap-6" noValidate>
            {/* SIG Selector */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                1. Select SIG / Club Event
              </span>

              {catalogLoading ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                  {Array.from({ length: 5 }, (_, i) => (
                    <div
                      key={i}
                      className="h-14 rounded-xl border border-border bg-muted/50 animate-pulse-soft"
                    />
                  ))}
                </div>
              ) : (
                <div
                  role="radiogroup"
                  aria-label="WebClub SIG selector"
                  className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5"
                >
                  {sigs.map((sig) => {
                    const selected = sig.id === selectedSigId
                    return (
                      <button
                        key={sig.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => handleSigChange(sig.id)}
                        className={cn(
                          'flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition-all',
                          selected
                            ? 'border-brand bg-brand-soft/65 ring-1 ring-brand/40'
                            : 'border-border bg-background hover:border-brand/40 hover:bg-muted/40'
                        )}
                      >
                        <span className="text-xs font-bold text-foreground">
                          {sig.shortName}
                        </span>
                        <span className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                          {sig.events?.length || 0} events
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {activeSig && (
                <p className="text-[11.5px] text-muted-foreground">
                  <span className="font-semibold text-foreground">{activeSig.name}:</span>{' '}
                  {activeSig.tagline}
                </p>
              )}
            </div>

            {/* Event Name Dropdown (+ optional custom input) */}
            <div className="flex flex-col gap-2">
              <label
                htmlFor="spam-event-select"
                className="text-xs font-bold uppercase tracking-wider text-foreground"
              >
                2. Event Name
              </label>
              <select
                id="spam-event-select"
                value={selectedEventId}
                onChange={(e) => handleEventChange(e.target.value)}
                disabled={catalogLoading || !activeSig}
                className="h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm font-medium text-foreground transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25 disabled:opacity-60"
              >
                {activeEvents.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
                <option value={CUSTOM_EVENT_VALUE}>+ Custom event name...</option>
              </select>

              {isCustomEvent ? (
                <input
                  id="spam-custom-event"
                  type="text"
                  value={customEventName}
                  onChange={(e) => setCustomEventName(e.target.value)}
                  placeholder="Enter your custom event name..."
                  maxLength={200}
                  className="mt-1 h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
                />
              ) : (
                activeEventObj && (
                  <div className="rounded-xl border border-border bg-muted/35 px-3.5 py-2.5 text-xs text-muted-foreground">
                    <p>{activeEventObj.description}</p>
                    {activeEventObj.tags?.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {activeEventObj.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md border border-border bg-card px-2 py-0.5 font-mono text-[10px] font-medium text-foreground"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )
              )}
            </div>

            {/* Date, Mode (Offline/Online), and Location */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="spam-date"
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground"
                >
                  <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  3. Date &amp; Time
                </label>
                <input
                  id="spam-date"
                  type="text"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  placeholder="e.g. Jan 15, 2027 · 6:00 PM"
                  maxLength={100}
                  className="h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
                />
              </div>

              <div className="flex flex-col gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
                  <Globe className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  Event Type
                </span>
                <div
                  role="radiogroup"
                  aria-label="Event type"
                  className="grid h-11 grid-cols-2 gap-1.5 rounded-xl border border-border bg-muted/40 p-1"
                >
                  {[
                    { value: 'offline', label: 'Offline' },
                    { value: 'online', label: 'Online' },
                  ].map((option) => {
                    const selected = eventType === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setEventType(option.value)}
                        className={cn(
                          'rounded-lg text-xs font-semibold transition-all',
                          selected
                            ? 'bg-card text-foreground shadow-xs ring-1 ring-border'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label
                  htmlFor="spam-location"
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground"
                >
                  <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  {eventType === 'offline' ? 'Venue / Location' : 'Platform / Meet Link'}
                </label>
                <input
                  id="spam-location"
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={
                    eventType === 'offline'
                      ? 'e.g. WebClub Office / LHC-C Seminar Hall'
                      : 'e.g. Google Meet / Zoom (link in bio)'
                  }
                  maxLength={250}
                  className="h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
                />
              </div>
            </div>

            {/* Prompt Input */}
            <div className="flex flex-col gap-2">
              <label
                htmlFor="spam-prompt"
                className="text-xs font-bold uppercase tracking-wider text-foreground"
              >
                4. Prompt / Extra Instructions
              </label>
              <textarea
                id="spam-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                maxLength={1000}
                placeholder="e.g. Target 1st years, hype up the hands-on demo, mention laptops required, registration link: https://..."
                className="w-full resize-y rounded-xl border border-input bg-background px-4 py-3 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
              />
            </div>

            {/* Generate / Stop Row */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <Button
                  type="submit"
                  size="lg"
                  variant="primary"
                  disabled={busy || isGeneratingPoster || catalogLoading}
                  className="flex-1"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Generating spam &amp; poster prompt...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>Generate Spam &amp; Poster Prompt</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </Button>

                {(busy || isGeneratingPoster) && (
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    onClick={handleStop}
                    aria-label="Stop generation"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Stop</span>
                  </Button>
                )}
              </div>

              {notice && (
                <div
                  role="status"
                  aria-live="polite"
                  className={cn(
                    'flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed',
                    notice.tone === 'error'
                      ? 'border-destructive/30 bg-destructive/10 text-destructive'
                      : notice.tone === 'success'
                        ? 'border-success/30 bg-success-soft text-success'
                        : 'border-brand/25 bg-brand-soft/60 text-brand-soft-foreground'
                  )}
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{notice.message}</span>
                </div>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Output Area */}
      {hasOutput && (
        <div
          id="spam-output"
          className="mt-6 grid grid-cols-1 items-start gap-6 xl:grid-cols-2 scroll-mt-24"
        >
          {/* WhatsApp Spam Card */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-5 py-4">
              <div className="flex items-center gap-2">
                {busy ? (
                  <Badge variant="brand">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-brand animate-pulse"
                    />
                    {isRegenerating ? 'Regenerating' : 'Streaming'}
                  </Badge>
                ) : (
                  <Badge variant="success">
                    <MessageSquareText className="h-3 w-3" aria-hidden="true" />
                    WhatsApp Ready
                  </Badge>
                )}
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  {activeSig?.shortName}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Message view mode"
                  className="flex rounded-lg border border-border bg-background p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('formatted')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                      viewMode === 'formatted'
                        ? 'bg-secondary text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('raw')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                      viewMode === 'raw'
                        ? 'bg-secondary text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Raw
                  </button>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleCopy(spamText, 'spam')}
                  disabled={!spamText}
                >
                  {copiedKey === 'spam' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy Spam
                    </>
                  )}
                </Button>
              </div>
            </div>

            <CardContent className="p-5">
              {!spamText && busy ? (
                <div className="space-y-3">
                  <div className="h-4 w-3/5 rounded bg-muted animate-pulse-soft" />
                  <div className="h-4 w-full rounded bg-muted animate-pulse-soft" />
                  <div className="h-4 w-11/12 rounded bg-muted animate-pulse-soft" />
                  <div className="h-4 w-2/3 rounded bg-muted animate-pulse-soft" />
                </div>
              ) : viewMode === 'raw' ? (
                <pre className="max-h-[460px] overflow-auto rounded-xl border border-border bg-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap">
                  {spamText}
                </pre>
              ) : (
                <div className="max-h-[460px] overflow-auto rounded-2xl border border-border bg-success-soft/35 p-4 text-sm leading-relaxed text-foreground whitespace-pre-wrap">
                  {renderWhatsAppInline(spamText)}
                </div>
              )}

              {/* Regenerate with custom prompt */}
              <form
                onSubmit={handleRegenerateSpam}
                className="mt-5 border-t border-border pt-4"
              >
                <label
                  htmlFor="spam-regen-prompt"
                  className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-foreground"
                >
                  Regenerate with custom prompt
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="spam-regen-prompt"
                    type="text"
                    value={regenPrompt}
                    onChange={(e) => setRegenPrompt(e.target.value)}
                    placeholder="e.g. Make it shorter, funnier, and add a reminder to bring laptops"
                    maxLength={1000}
                    className="h-10 flex-1 rounded-xl border border-input bg-background px-3.5 text-xs text-foreground placeholder:text-muted-foreground/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    disabled={busy || !spamText}
                    className="h-10 shrink-0"
                  >
                    <RefreshCw
                      className={cn('h-3.5 w-3.5', isRegenerating && 'animate-spin')}
                      aria-hidden="true"
                    />
                    <span>Regenerate Spam</span>
                  </Button>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {REGEN_SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => setRegenPrompt(suggestion)}
                      className="rounded-lg border border-border bg-muted/40 px-2 py-1 text-[10.5px] font-medium text-muted-foreground transition-colors hover:border-brand/40 hover:bg-brand-soft/60 hover:text-foreground"
                    >
                      + {suggestion}
                    </button>
                  ))}
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Canva AI / ChatGPT Poster Maker Prompt Card */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-5 py-4">
              <div className="flex items-center gap-2">
                {isGeneratingPoster ? (
                  <Badge variant="brand">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Crafting Prompt
                  </Badge>
                ) : (
                  <Badge variant="outline">
                    <Palette className="h-3 w-3 text-brand" aria-hidden="true" />
                    Canva AI / ChatGPT Poster Prompt
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleRegeneratePoster}
                  disabled={isGeneratingPoster || busy}
                >
                  <RefreshCw
                    className={cn('h-3.5 w-3.5', isGeneratingPoster && 'animate-spin')}
                    aria-hidden="true"
                  />
                  Regenerate
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleCopy(posterPrompt, 'poster')}
                  disabled={!posterPrompt}
                >
                  {copiedKey === 'poster' ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy Prompt
                    </>
                  )}
                </Button>
              </div>
            </div>

            <CardContent className="p-5">
              {isGeneratingPoster && !posterPrompt ? (
                <div className="space-y-3">
                  <div className="h-4 w-4/5 rounded bg-muted animate-pulse-soft" />
                  <div className="h-4 w-full rounded bg-muted animate-pulse-soft" />
                  <div className="h-4 w-11/12 rounded bg-muted animate-pulse-soft" />
                  <div className="h-4 w-3/4 rounded bg-muted animate-pulse-soft" />
                </div>
              ) : posterPrompt ? (
                <>
                  <div className="max-h-[460px] overflow-auto rounded-xl border border-border bg-muted/40 p-4 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap">
                    {posterPrompt}
                  </div>
                  <p className="mt-3 text-[11.5px] text-muted-foreground">
                    Paste this prompt directly into <strong className="text-foreground">Canva Magic Media</strong> or{' '}
                    <strong className="text-foreground">ChatGPT</strong> to generate a 4:5 (1080×1350) event poster ready for WhatsApp &amp; Instagram.
                  </p>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No poster prompt generated yet. Click <strong>Regenerate</strong> to create one.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  )
}
