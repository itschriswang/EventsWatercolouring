import { useEffect, useId, useRef, useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import Label from './Label.jsx'
import CopyEmail from './CopyEmail.jsx'
import Postcard from './Postcard.jsx'
import { CalendarDateIcon } from './icons/FreehandIcons.jsx'
import { SPRING,
  EMAIL,
  FORMSPREE_ENDPOINT,
  FORMSPREE_READY,
  isValidEmail,
  asset, REVEAL_VIEWPORT } from '../lib/site.js'
import { ENQUIRY } from '../content.js'
import { track } from '../lib/analytics.js'
import usePinchZoomed from '../hooks/usePinchZoom.js'

// Pull a first name out of the full name field for the thank-you greeting:
// the first whitespace-delimited token, with its first letter capitalised so
// "sarah lee" still greets as "Sarah". Returns '' when there's nothing usable.
const firstNameOf = (name = '') => {
  const token = name.trim().split(/\s+/)[0] || ''
  return token ? token.charAt(0).toUpperCase() + token.slice(1) : ''
}

// Compose a mailto: link from the enquiry fields — used as a graceful fallback
// when the Formspree endpoint is not yet configured or the request fails.
// `subject` follows the page's audience (see the mailSubject prop): a planner
// enquiring from /corporate/ shouldn't send "Wedding watercolour enquiry".
const mailtoFor = (data, subject = 'Wedding watercolour enquiry') => {
  const body = [
    `Name: ${data.name}`,
    data.phone && `Phone: ${data.phone}`,
    `Email: ${data.email}`,
    data.contactMethod && `Preferred contact: ${data.contactMethod}`,
    data.date
      ? `Date: ${data.date}`
      : data.date_unknown
      ? 'Date: Not sure yet'
      : null,
    data.venue && `Venue: ${data.venue}`,
    data.package && `Looking for: ${data.package}`,
    data.hours &&
      `Hours: ${data.hours}${
        data.guests
          ? ` (about ${data.guests} guests painted, ${data.pieces} paintings)`
          : data.pieces
          ? ` (about ${data.pieces} paintings)`
          : ''
      }`,
    '',
    data.message || '',
  ]
    .filter(Boolean)
    .join('\n')
  return `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

// The event-type options, as { label, deepLink } (see ENQUIRY.packageOptions).
// `deepLink` is the `?event=` value the header's Book an event menu and the
// footer's event links pass, so a visitor who has already said what kind of
// event they are running does not get asked again on arrival.
const PACKAGE_OPTIONS = ENQUIRY.packageOptions

// Resolve `?event=` on the current URL to one of the options above. Returns ''
// for a missing or unrecognised value, which simply leaves the question
// unanswered — a stale or hand-typed link can never preselect something the
// visitor did not choose.
const packageFromUrl = () => {
  if (typeof window === 'undefined') return ''
  const key = new URLSearchParams(window.location.search).get('event')
  if (!key) return ''
  return PACKAGE_OPTIONS.find((o) => o.deepLink === key)?.label || ''
}

// Local-timezone YYYY-MM-DD for the date picker's `min` — the event is always
// in the future, so greying out the past stops a mistyped year (or a stray
// scroll to last March) from slipping through unnoticed.
const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// The three sheets of the reply card, in order.
const LAST_STEP = 2
const STEP_COUNT = LAST_STEP + 1

// Steps switch on a quick ease-out tween — a spring that feels right for
// entrances reads as sluggish between quiz questions, where the next sheet
// should arrive the moment it's asked for.
const STEP_TWEEN = { duration: 0.26, ease: [0.25, 1, 0.5, 1] }

// Slide direction follows navigation: forward pulls the next sheet in from
// the right, Back returns it from the left. Zeroed under reduced motion.
const stepVariants = (reduce) => ({
  enter: (d) => ({ opacity: 0, x: reduce ? 0 : 28 * d }),
  center: { opacity: 1, x: 0 },
  exit: (d) => ({ opacity: 0, x: reduce ? 0 : -28 * d }),
})

// Tappable answer chip — same family as the planner's hour buttons, so the
// quiz reads as more of the site's existing language, not a new widget.
// min-h + inline-flex centre: py-2 alone left the chip ~36px tall, under the
// 44px touch-target minimum — and these chips ARE the enquiry flow on a phone.
const chipClass = (on) =>
  // 16px, not 14px, and full ink when unselected: these chips carry the
  // longest labels on the card ("Live painting at a corporate event or brand
  // activation") and are the first thing the card asks anyone to read.
  'inline-flex min-h-[46px] items-center rounded-full border px-4 py-2.5 text-left text-[1rem] leading-snug transition-colors duration-300 ' +
  (on
    ? 'border-terracotta bg-terracotta font-semibold text-paper'
    : 'border-ink/30 text-ink hover:border-terracotta/60 hover:bg-ink/[0.03]')

/**
 * Enquiry form, staged as a hand-placed reply card.
 *
 * Rather than blending into the page like the sections above it, the form sits
 * on a deckle-edged sheet of watercolour paper (torn edges are a live SVG
 * turbulence + displacement filter, see DecklePaper), layered over a second
 * sheet and cast in a soft shadow so it reads as a physical object laid on the
 * table. The card is tilted at rest and straightens (`focus-within`) when the
 * visitor starts filling it in. Submitting presses a terracotta wax seal.
 *
 * The card asks its questions one sheet at a time — what are you after (a
 * tap), when and where (mostly skippable), then a name and an email — so the
 * enquiry feels like three small answers rather than one long form. Because
 * earlier sheets are unmounted by the time the seal is pressed, every answer
 * lives in state and submit builds its own FormData, with the exact field
 * names the old one-sheet form posted. The only additions are `hours` and
 * `pieces`, carried in from the planner and appended only when it sent them,
 * so an enquiry that never touched it posts the original field set exactly.
 *
 * Form and confirmation share the SAME card: on a confirmed send the sheet
 * floods with pigment and becomes the handwritten thank-you, so the note never
 * appears out of nowhere. Submissions POST to Formspree (see FORMSPREE_ENDPOINT
 * in lib/site.js); if the endpoint is unconfigured or the request fails it
 * falls back to opening the visitor's email client.
 */
/**
 * `title` and `mailSubject` let the standalone pages speak to their own
 * audience — /corporate/ passes "your event." and an event mail subject so
 * the card stops assuming every enquirer is a couple.
 */
export default function EnquireForm({
  initialPackage = '',
  dateLabel = 'Wedding date',
  title = ENQUIRY.title,
  mailSubject = 'Wedding watercolour enquiry',
}) {
  const reduce = useReducedMotion()
  const zoomed = usePinchZoomed()
  const uid = useId().replace(/:/g, '')
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [error, setError] = useState('')
  // Which field the current error belongs to, so it can be wired to the input
  // via aria-invalid / aria-describedby for screen-reader users.
  const [invalidField, setInvalidField] = useState('')
  // Neutral, non-error guidance (e.g. when we hand off to the email client).
  const [notice, setNotice] = useState('')
  // When a send can't be confirmed, offer the email route as a visible link
  // instead of auto-navigating to mailto: — on a machine with no mail handler
  // that navigation does nothing visible and the enquiry looks lost.
  const [mailtoVisible, setMailtoVisible] = useState(false)
  // Second spam tripwire beside the honeypot: a human takes longer than a few
  // seconds to get through three sheets; a scripted POST fills them instantly.
  const startedAt = useRef(Date.now())

  // Every answer, across all three sheets. `initialPackage` lets other pages
  // (e.g. /corporate/) open the card with their audience's option already
  // chosen; the planner event below fills `package` the same way, and brings
  // its own hours with it.
  const [f, setF] = useState({
    name: '',
    phone: '',
    email: '',
    contactMethod: '',
    venue: '',
    // The page's own default (e.g. /corporate/), unless the link that got
    // here named an event type.
    package: packageFromUrl() || initialPackage,
    date: '',
    dateUnknown: false,
    message: '',
    // Carried in from the planner, never typed — see the listener below.
    hours: '',
    pieces: '',
    // The planner now leads with guests, so the guest figure rides along with
    // the painting count rather than the reply having to re-derive it.
    guests: '',
  })
  const set = (key) => (e) => {
    const v = e.target.value
    setF((p) => ({ ...p, [key]: v }))
  }

  // Hoisted above `stepError` below, which reads the sheets' error copy.
  const S = ENQUIRY.steps
  // Not a sheet of its own — the planner's numbers read back across all three.
  const FP = ENQUIRY.fromPlanner

  const [step, setStep] = useState(0)
  const [dir, setDir] = useState(1)
  // Focus follows the step change so keyboard and screen-reader users land on
  // the fresh sheet — but never on first mount, which would yank the page.
  const navigated = useRef(false)
  const stepRef = useRef(null)
  const goto = (next) => {
    // Leaving the first sheet for the first time is the "someone is actually
    // filling this in" moment — the funnel's entry event.
    if (next === 1 && step === 0 && !navigated.current) track('Enquiry Started')
    navigated.current = true
    setDir(next > step ? 1 : -1)
    setStep(next)
    setError('')
    setInvalidField('')
  }
  useEffect(() => {
    if (!navigated.current) return
    stepRef.current?.focus({ preventScroll: true })
  }, [step])

  // What each sheet needs before it will let you past.
  //
  // Nothing used to: Continue called `goto` straight out, so all three
  // questions could be walked through untouched and the enquiry arrived
  // saying nothing at all. Both gated sheets have a "Not sure yet" among
  // their answers, so this asks a visitor to say they don't know rather than
  // to know — the friction is one tap, and only for someone who would
  // otherwise have sent an empty card. The last sheet is validated on submit
  // instead (name and email, below), where its own errors already live.
  const stepError = (n) => {
    if (n === 0 && !f.package) return S.what.error
    if (n === 1 && !f.date && !f.dateUnknown) return S.when.error
    return ''
  }

  // The group to send focus to when a sheet fails, so keyboard and
  // screen-reader users land on the question rather than hunting for it. Same
  // job `focusField` does for the named inputs on the last sheet.
  const choiceRef = useRef(null)

  // Every forward move goes through here — the Continue button AND the
  // implicit submit an Enter keypress fires (see onSubmit). Routing only the
  // button through the guard would leave Enter as a way straight past it.
  const advance = () => {
    const message = stepError(step)
    if (message) {
      setError(message)
      setInvalidField(step === 0 ? 'package' : 'date')
      setNotice('')
      // Focus whatever the sheet is missing: the radios on the first, the
      // date field on the second (its "Not sure yet" is the next stop after).
      const group = choiceRef.current
      ;(group?.querySelector('input, button') ?? group)?.focus?.()
      return
    }
    goto(step + 1)
  }

  // The planner (NightPlanner.jsx) dispatches this just before the anchor
  // navigation lands here — prefill, but never overwrite words the visitor
  // has already typed.
  //
  // The hours are the exception, and deliberately so: they are the one answer
  // here nobody can type, so there is nothing of theirs to protect and the
  // latest press always wins. Guarding them the way `package` is guarded is
  // what made the button lie — pick 3 hours, think better of it, pick 5 and
  // press again, and the enquiry still went out saying 3.
  //
  // They no longer land in `message` either. That box belongs to the visitor,
  // and a sentence sitting in it on arrival both reads as something they wrote
  // and can't be refreshed without eating what they might have written since.
  useEffect(() => {
    const onPlanner = (e) => {
      const { hours, pieces, guests } = e.detail || {}
      if (!hours) return
      setF((p) => ({
        ...p,
        hours,
        pieces: pieces || '',
        guests: guests || '',
        package: p.package || PACKAGE_OPTIONS[0].label,
      }))
    }
    window.addEventListener('ew:planner-enquire', onPlanner)
    return () => window.removeEventListener('ew:planner-enquire', onPlanner)
  }, [])

  // Focus the first field that failed validation so keyboard and screen-reader
  // users land on the problem instead of hunting for it.
  const focusField = (form, name) => form?.elements?.[name]?.focus?.()

  const onSubmit = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    if (form._gotcha.value) return // honeypot tripped
    // Sub-4-second completion of a three-sheet card is a bot, not a person.
    // Same silent drop as the honeypot so scripts learn nothing.
    if (step === LAST_STEP && Date.now() - startedAt.current < 4000) return
    // Enter partway through the quiz means "continue", not "send" — the seal
    // only exists on the last sheet, but implicit submission doesn't care.
    // Through `advance`, not `goto`, so Enter meets the same gate the button
    // does rather than being the way around it.
    if (step < LAST_STEP) {
      advance()
      return
    }

    const data = { ...f, date_unknown: f.dateUnknown ? 'true' : '' }

    setNotice('')
    if (!data.name?.trim()) {
      setError('Please add your name so I know who I am writing back to.')
      setInvalidField('name')
      focusField(form, 'name')
      return
    }
    if (!data.email?.trim() || !isValidEmail(data.email)) {
      setError('That email address looks off. It should look like name@example.com.')
      setInvalidField('email')
      focusField(form, 'email')
      return
    }
    setError('')
    setInvalidField('')

    // No real Formspree id set yet: hand the enquiry to the visitor's email
    // client. We can't confirm it actually sent, so we DON'T show the success
    // state — we guide them, with the mailto as a visible link they choose.
    if (!FORMSPREE_READY) {
      setNotice(
        `Sending from this page is down for now. The pre-filled email below has all your answers, or write to ${EMAIL} directly.`,
      )
      setMailtoVisible(true)
      return
    }

    setSending(true)
    try {
      // Same field set the one-sheet form used to post, rebuilt from state
      // (earlier sheets are unmounted, so the DOM no longer holds them).
      const fd = new FormData()
      fd.append('_gotcha', form._gotcha.value)
      for (const k of ['name', 'phone', 'email', 'contactMethod', 'date', 'venue', 'package', 'message']) {
        fd.append(k, f[k])
      }
      if (f.dateUnknown) fd.append('date_unknown', 'true')
      // Appended only when the planner actually sent them, the way
      // `date_unknown` is: an enquiry that never touched the planner posts the
      // exact field set it always did, rather than an empty "hours" row.
      if (f.hours) {
        fd.append('hours', String(f.hours))
        if (f.pieces) fd.append('pieces', String(f.pieces))
        if (f.guests) fd.append('guests', String(f.guests))
      }
      // Abort after 15s: a stalled connection (venue wifi) otherwise never
      // rejects, leaving the seal spinning forever with the retry/mailto
      // fallback in the catch below never offered.
      const res = await fetch(FORMSPREE_ENDPOINT, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: fd,
        signal: AbortSignal.timeout(15000),
      })
      if (!res.ok) throw new Error('Bad response')
      // Only now, on a confirmed send, do we show the thank-you — greeted by
      // name, so it reads like a real reply rather than a generic receipt.
      setFirstName(firstNameOf(data.name))
      setSent(true)
      setMailtoVisible(false)
      track('Enquiry Sent', { package: f.package || 'unspecified' })
    } catch {
      track('Enquiry Failed')
      // Network or server error. The answers stay in state, the seal stays on
      // the sheet, so "try again" is just pressing it again — plus a visible
      // pre-filled email link as the second route out.
      setError(
        navigator.onLine === false
          ? 'You look offline. Your answers are safe on this page, so reconnect and press the seal again, or use the email link below.'
          : 'Something went wrong sending that. Your answers are still here, so press the seal to try again, or use the email link below.',
      )
      setMailtoVisible(true)
    } finally {
      setSending(false)
    }
  }


  return (
    // The header CTA / dock / footer jumps that target this card used to land
    // it clipped behind the desktop header, and carried a `!scroll-mt-*`
    // override to fix that one section. index.css now takes the chrome out of
    // the scrollport itself (`html { scroll-padding-top }`), so every anchor
    // clears the header without opting in.
    <section
      id="enquiry"
      className="relative w-full px-[5vw] pt-[clamp(3rem,6vw,5.5rem)] pb-[clamp(3.5rem,7vw,6rem)]"
    >
      {/* `lg:gap-x-8`, not `gap-x-8`: below lg both columns are col-span-12
          and the horizontal gap buys nothing, but a 12-track grid still
          reserves all 11 of them — 352px of gap inside a 288px content box on
          a 320px phone. The tracks clamp to zero and the whole column
          overflows by 32px, taking the address and its copy button off the
          right edge (body is `overflow-x: clip`, so it silently truncates
          rather than scrolling). Gap only once there are columns to separate. */}
      <div className="grid grid-cols-12 gap-y-12 lg:gap-x-8">
        <div className="relative col-span-12 lg:col-span-4">
          <Label gradient={['#F2A6C1', '#DB6E97']}>{ENQUIRY.label}</Label>
          <h2 className="display-lg mt-5 text-ink">
            {title[0]}
            <br />
            {/* Solid, in the same olive as every other emphasised heading word
                (SplitText's emphasis colour). It was filled with the rainbow
                wash the Enquire pills wear, which made a heading look like a
                button; the gradient is kept for the one thing you press. */}
            <em style={{ color: 'var(--emph-color, var(--c-terracotta))' }}>{title[1]}</em>
          </h2>
          <p className="mt-6 max-w-sm leading-relaxed text-ink-soft">{ENQUIRY.intro}</p>
          {/* The address, with a copy action beside it — a visitor who would
              rather write from their own mail account shouldn't have to hand
              select it off the page (see CopyEmail). */}
          <div className="mt-7">
            {/* "Or email" named the medium, which the address underneath was
                already doing. This names the choice instead — the card, or
                Chris's inbox from wherever you normally write — which is the
                only thing a visitor is actually deciding here. */}
            <span className="font-mono text-[0.875rem] uppercase tracking-[0.12em] text-ink-soft">
              Rather write it yourself?
            </span>
            <CopyEmail className="mt-2.5" />
          </div>
          {/* Bouquet — flipped, beneath the heading, widescreen only */}
          <img
            src={asset('assets/art-bouquet_transparent.webp')}
            alt=""
            aria-hidden="true"
            className="pointer-events-none mt-10 hidden w-64 opacity-90 [transform:scaleX(-1)] lg:block"
          />
        </div>

        {/* The card column. The outer wrapper carries the resting tilt and
            straightens on focus-within; the inner motion.div settles the sheet
            into place on first reveal (a placed-on-the-table drop). Tilt is a
            static transform, safe under reduced-motion. */}
        <div className="col-span-12 lg:col-span-7 lg:col-start-6">
          <div className="-rotate-1 transition-transform duration-500 ease-organic hover:-rotate-[0.4deg] focus-within:rotate-0">
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 26 }}
              whileInView={{ opacity: 1, y: 0 }}
              animate={zoomed ? { opacity: 1, y: 0 } : undefined}
              viewport={REVEAL_VIEWPORT}
              transition={SPRING}
              className="relative"
            >
              <DecklePaper id={uid} />

              {/* Pigment life clipped to roughly the paper bounds — a resting
                  wash in both states, plus a one-time flood when the note
                  arrives. Sits above the paper, below the content. */}
              <div className="pointer-events-none absolute inset-[3%] z-[1] overflow-hidden rounded-[3px]">
                {[
                  { c: '#F2A6C1', pos: '-right-10 -top-12 h-52 w-52', o: 0.14 },
                  { c: '#D4B6E6', pos: '-left-10 bottom-0 h-44 w-44', o: 0.12 },
                ].map((b, i) => (
                  <span
                    key={i}
                    aria-hidden="true"
                    // zoom-mute: blurred multiply blobs glitch during
                    // pinch-zoom re-raster; at 0.12–0.14 opacity their
                    // absence while zoomed is invisible (see index.css).
                    className={`zoom-mute absolute ${b.pos} rounded-full mix-blend-multiply`}
                    style={{
                      opacity: b.o,
                      background: `radial-gradient(circle at 50% 50%, ${b.c}, transparent 68%)`,
                      filter: 'blur(30px)',
                    }}
                  />
                ))}
                {sent && (
                  <motion.span
                    aria-hidden="true"
                    initial={reduce ? { opacity: 0.12 } : { opacity: 0, scale: 0.4 }}
                    animate={reduce ? { opacity: 0.12 } : { opacity: [0, 0.22, 0.12], scale: 1.7 }}
                    transition={reduce ? { duration: 0 } : { duration: 1.6, ease: [0.22, 0.61, 0.36, 1] }}
                    className="zoom-mute absolute left-1/2 top-1/2 h-[120%] w-[120%] -translate-x-1/2 -translate-y-1/2 rounded-full mix-blend-multiply"
                    style={{
                      background:
                        'radial-gradient(circle at 50% 50%, #F2A6C1, rgba(212,182,230,0.5) 45%, transparent 72%)',
                      filter: 'blur(34px)',
                    }}
                  />
                )}
              </div>

              {/* Content sits above paper + wash, textured with the site grain. */}
              <div className="paper-grain relative z-10 px-[clamp(1.75rem,4vw,3rem)] py-[clamp(1.75rem,4vw,2.75rem)]">
                {/* Card header — a progress tracker, and nothing else.
                    It used to read "Reply card" beside an orchid drop, in the
                    same costume as the "ENQUIRE" section marker a few hundred
                    pixels to its left: two labels of equal weight in one
                    viewport, one of them naming a form the visitor is already
                    looking at. It told nobody anything they could not see, and
                    it blunted the section marker beside it.

                    What the visitor actually wants at this moment is how much
                    of this is left, which was the smallest, faintest thing on
                    the card. So the count moves to the front and gets a track
                    to fill — the same delivery-tracker read as the evening
                    timeline's spine, which is where this site already says
                    "here is where you are in something". Both states keep it:
                    on a confirmed send every segment is full and the count
                    becomes "Sealed", so the sheet closes its own loop. */}
                <div className="mb-7 flex items-center justify-between gap-4 border-b border-line/80 pb-4">
                  <div aria-hidden="true" className="flex items-center gap-1.5">
                    {Array.from({ length: STEP_COUNT }, (_, i) => (
                      <span
                        key={i}
                        className="h-[3px] w-9 overflow-hidden rounded-full bg-line"
                      >
                        {/* scaleX from a left origin, so a segment fills the
                            way the wash runs rather than fading on the spot.
                            Reduced motion snaps it — the state still reads. */}
                        <motion.span
                          className="block h-full w-full origin-left rounded-full"
                          style={{
                            background: 'linear-gradient(to right, #F2A6C1, #DB6E97)',
                          }}
                          initial={false}
                          animate={{ scaleX: sent || i <= step ? 1 : 0 }}
                          transition={reduce ? { duration: 0 } : STEP_TWEEN}
                        />
                      </span>
                    ))}
                  </div>
                  <span className="font-body text-[0.875rem] font-semibold tracking-[0.01em] text-ink-soft">
                    {sent ? 'Sealed' : `Step ${step + 1} of ${STEP_COUNT}`}
                  </span>
                </div>

                {/* What "Enquire with these hours" actually buys the visitor.
                    Without it the button's entire effect was a scroll: the
                    card that opened asked about package type and said nothing
                    about the hours just chosen, so the press read as a dead
                    link and the number only surfaced two sheets later.
                    It sits above the sheets rather than inside one, so it
                    survives the step swap and stays in view the whole way
                    through — and it is a receipt, not a question: the answer
                    is already made, so there is nothing to fill in.

                    The live region is always mounted and only its contents are
                    conditional; a region inserted together with its text is
                    announced unreliably, and this appears as the result of a
                    press the visitor has just made. */}
                <div aria-live="polite">
                  {!sent && f.hours && (
                    // Body copy at the hint's own size, not fine print. Set
                    // small and mono it read as a footnote on the card, which
                    // is the same failure as not showing it: the number the
                    // visitor pressed a button to bring here has to be the
                    // thing they see, so it carries a ground and a rule of its
                    // own rather than tucking under the progress row.
                    <div className="mt-5 rounded-2xl border border-terracotta/25 bg-terracotta/[0.055] px-4 py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-body text-[0.875rem] font-semibold tracking-[0.01em] text-terracotta">
                          {FP.label}
                        </span>
                        <button
                          type="button"
                          aria-label={FP.clearLabel}
                          onClick={() =>
                            setF((p) => ({ ...p, hours: '', pieces: '', guests: '' }))
                          }
                          className="shrink-0 rounded font-body text-[0.875rem] font-semibold text-ink-soft underline decoration-terracotta/60 underline-offset-4 outline-none transition-colors hover:text-ink focus-visible:text-terracotta"
                        >
                          {FP.clear}
                        </button>
                      </div>
                      {/* Reads back the figure the planner LED with, which is
                          guests. Falls back to the painting count for a link
                          from an older session that only carried that. */}
                      <p className="mt-2 text-[1rem] leading-[1.6] text-ink-soft">
                        <b className="num-wide font-normal text-ink">{f.hours}</b>{' '}
                        {FP.hoursTail}
                        {f.guests || f.pieces ? (
                          <>
                            , {FP.piecesLead}{' '}
                            <b className="num-wide font-normal text-ink">
                              {f.guests || f.pieces}
                            </b>{' '}
                            {f.guests ? FP.piecesTail : FP.piecesTailPaintings}
                          </>
                        ) : null}
                        . {FP.sent}
                      </p>
                    </div>
                  )}
                </div>

                <AnimatePresence mode="wait">
                  {sent ? (
                    // The metaphor completes here: the seal was pressed, the
                    // sheet flooded with pigment, and the thank-you arrives
                    // as a mailed postcard — stamped with a keepsake and
                    // postmarked today (see Postcard.jsx).
                    <motion.div
                      key="confirm"
                      initial={{ opacity: 0, y: reduce ? 0 : 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={SPRING}
                      className="relative"
                    >
                      <Postcard firstName={firstName} reduce={reduce} />
                    </motion.div>
                  ) : (
                    <motion.form key="form" noValidate onSubmit={onSubmit} initial={false}>
                      {/* honeypot — lives outside the sheets so it's always
                          mounted, whatever step is showing */}
                      <label className="absolute left-[-9999px]" aria-hidden="true">
                        Leave this empty
                        <input type="text" name="_gotcha" tabIndex={-1} autoComplete="off" />
                      </label>

                      {/* Screen-reader step announcer. The sheets swap visually
                          and focus moves to the fresh sheet, but a polite live
                          region guarantees the step change — and the question it
                          now asks — is spoken. Visually hidden; the sighted cue
                          is the "N of 3" counter in the card header. */}
                      <p className="sr-only" aria-live="polite">
                        {`Step ${step + 1} of ${STEP_COUNT}: ${[S.what.q, S.when.q, S.who.q][step]}`}
                      </p>

                      <AnimatePresence mode="wait" initial={false} custom={dir}>
                        <motion.div
                          key={step}
                          ref={stepRef}
                          tabIndex={-1}
                          custom={dir}
                          variants={stepVariants(reduce)}
                          initial="enter"
                          animate="center"
                          exit="exit"
                          transition={STEP_TWEEN}
                          className="outline-none"
                        >
                          {step > 0 && (
                            <button
                              type="button"
                              onClick={() => goto(step - 1)}
                              className="mb-5 inline-flex min-h-[40px] items-center gap-2 font-body text-[0.9375rem] font-semibold tracking-[0.005em] text-ink-soft transition-colors hover:text-ink"
                            >
                              <span aria-hidden="true">←</span>
                              {S.back}
                            </button>
                          )}

                          {step === 0 && (
                            <>
                              <StepHeading q={S.what.q} hint={S.what.hint} />
                              {/* Real radios (visually hidden) under the chip
                                  styling: mutually exclusive answers get radio
                                  semantics and native arrow-key movement for
                                  free, instead of a row of aria-pressed
                                  toggles. Choosing no longer advances the
                                  sheet on its own — an answer changing your
                                  context the instant it's touched is exactly
                                  the WCAG 3.2.2 surprise — the Next button
                                  below is always there to move on. */}
                              <fieldset
                                className="mt-6 border-0 p-0"
                                aria-invalid={invalidField === 'package' || undefined}
                                aria-describedby={
                                  invalidField === 'package' ? 'enquire-error' : undefined
                                }
                              >
                                <legend className="sr-only">{S.what.q}</legend>
                                <div ref={choiceRef} className="flex flex-wrap gap-2">
                                  {PACKAGE_OPTIONS.map((o) => (
                                    <label
                                      key={o.label}
                                      className={
                                        chipClass(f.package === o.label) +
                                        ' cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-terracotta has-[:focus-visible]:ring-offset-2'
                                      }
                                    >
                                      <input
                                        type="radio"
                                        name="package-choice"
                                        value={o.label}
                                        checked={f.package === o.label}
                                        onChange={() => {
                                          setF((p) => ({ ...p, package: o.label }))
                                          // Answering IS the fix, so the
                                          // complaint goes the moment it lands.
                                          setError('')
                                          setInvalidField('')
                                        }}
                                        className="sr-only"
                                      />
                                      {o.label}
                                    </label>
                                  ))}
                                </div>
                              </fieldset>
                              <StepFooter error={error} onNext={advance} label={S.next} />
                            </>
                          )}

                          {step === 1 && (
                            <>
                              <StepHeading q={S.when.q} hint={S.when.hint} />
                              <div className="mt-6 grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-2">
                                <div ref={choiceRef} className="flex flex-col">
                                  <label
                                    htmlFor="f-date"
                                    className="mb-2 flex items-center gap-1.5 font-body font-bold text-[0.8125rem] uppercase tracking-[0.1em] text-ink"
                                  >
                                    <CalendarDateIcon width={15} height={15} className="text-terracotta" />
                                    {dateLabel}
                                  </label>
                                  <input
                                    id="f-date"
                                    type="date"
                                    name="date"
                                    min={todayISO()}
                                    value={f.date}
                                    aria-invalid={invalidField === 'date' || undefined}
                                    aria-describedby={
                                      invalidField === 'date' ? 'enquire-error' : undefined
                                    }
                                    onChange={(e) => {
                                      // A real date and "not sure yet" can't
                                      // both be true — picking one clears the other.
                                      setF((p) => ({ ...p, date: e.target.value, dateUnknown: false }))
                                      setError('')
                                      setInvalidField('')
                                    }}
                                    className="border-b border-ink/30 bg-transparent py-2 text-ink outline-none transition-colors focus:border-terracotta focus-visible:shadow-[0_1.5px_0_0_theme(colors.terracotta)]"
                                  />
                                  <button
                                    type="button"
                                    aria-pressed={f.dateUnknown}
                                    onClick={() => {
                                      setF((p) => ({ ...p, dateUnknown: !p.dateUnknown, date: '' }))
                                      setError('')
                                      setInvalidField('')
                                    }}
                                    className={'mt-4 w-fit ' + chipClass(f.dateUnknown)}
                                  >
                                    {S.notSure}
                                  </button>
                                </div>
                                <Field
                                  name="venue"
                                  label="Venue or city"
                                  placeholder="e.g. Melbourne"
                                  // Most answers here are a city, which is the
                                  // one part of an address autofill can offer.
                                  autoComplete="address-level2"
                                  value={f.venue}
                                  onChange={set('venue')}
                                />
                              </div>
                              <StepFooter error={error} onNext={advance} label={S.next} />
                            </>
                          )}

                          {step === 2 && (
                            <>
                              <StepHeading q={S.who.q} hint={S.who.hint} />
                              <div className="mt-6 grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-2">
                                <Field
                                  name="name"
                                  label="Your name"
                                  required
                                  autoComplete="name"
                                  invalid={invalidField === 'name'}
                                  value={f.name}
                                  onChange={set('name')}
                                />
                                <Field
                                  name="email"
                                  label="Email"
                                  type="email"
                                  required
                                  autoComplete="email"
                                  // An address is not prose: left to the
                                  // default, every desktop engine redlines it
                                  // and offers corrections for the domain.
                                  // `type="email"` already stops iOS
                                  // autocapitalising the first letter.
                                  spellCheck={false}
                                  invalid={invalidField === 'email'}
                                  value={f.email}
                                  onChange={set('email')}
                                />
                                <Field
                                  name="phone"
                                  label="Phone number"
                                  type="tel"
                                  autoComplete="tel"
                                  placeholder="e.g. 0400 000 000"
                                  value={f.phone}
                                  onChange={set('phone')}
                                />
                                <div className="flex flex-col">
                                  <span className="mb-2 font-body font-bold text-[0.8125rem] uppercase tracking-[0.1em] text-ink">
                                    Preferred contact method
                                  </span>
                                  <div
                                    role="group"
                                    aria-label="Preferred contact method"
                                    className="flex gap-2 py-1"
                                  >
                                    {['Email', 'Phone'].map((m) => (
                                      <button
                                        key={m}
                                        type="button"
                                        aria-pressed={f.contactMethod === m}
                                        onClick={() =>
                                          setF((p) => ({
                                            ...p,
                                            contactMethod: p.contactMethod === m ? '' : m,
                                          }))
                                        }
                                        className={chipClass(f.contactMethod === m)}
                                      >
                                        {m}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <div className="flex flex-col sm:col-span-2">
                                  <label
                                    htmlFor="f-message"
                                    className="mb-2 font-body font-bold text-[0.8125rem] uppercase tracking-[0.1em] text-ink"
                                  >
                                    Message <span className="font-normal text-ink-soft">(optional)</span>
                                  </label>
                                  <textarea
                                    id="f-message"
                                    name="message"
                                    rows={3}
                                    value={f.message}
                                    onChange={set('message')}
                                    placeholder="Tell me a little about the day, and the people who matter most."
                                    className="resize-none border-b border-ink/30 bg-transparent py-2 text-ink outline-none transition-colors placeholder:text-ink-soft focus:border-terracotta focus-visible:shadow-[0_1.5px_0_0_theme(colors.terracotta)]"
                                  />
                                </div>
                              </div>

                              <div className="mt-8 flex flex-col gap-4">
                                <SealButton sending={sending} />
                                {error && (
                                  <p id="enquire-error" role="alert" className="max-w-md text-[0.9375rem] leading-[1.6] text-rust">
                                    {error}
                                  </p>
                                )}
                                {notice && !error && (
                                  <p role="status" className="max-w-md text-[0.9375rem] leading-[1.6] text-ink-soft">
                                    {notice}
                                  </p>
                                )}
                                {mailtoVisible && (
                                  <a
                                    href={mailtoFor(
                                      { ...f, date_unknown: f.dateUnknown ? 'true' : '' },
                                      mailSubject,
                                    )}
                                    onClick={() => track('Enquiry Mailto')}
                                    className="w-fit rounded text-[0.9375rem] font-semibold text-ink underline decoration-terracotta/60 underline-offset-4 outline-none transition-colors hover:text-terracotta focus-visible:text-terracotta"
                                  >
                                    Open a pre-filled email with your answers
                                  </a>
                                )}
                              </div>
                            </>
                          )}
                        </motion.div>
                      </AnimatePresence>
                    </motion.form>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  )
}

/** The question each sheet asks, in the card's own voice. */
function StepHeading({ q, hint }) {
  return (
    <>
      <h3 className="card-title">{q}</h3>
      <p className="mt-2.5 max-w-md text-[1rem] leading-[1.6] text-ink-soft">{hint}</p>
    </>
  )
}

/**
 * Forward control between sheets — same pill as the planner's CTA, run the
 * full width of the sheet.
 *
 * It used to hug its label, which left the one thing you have to press on
 * each of the first two sheets as a small pill adrift under a row of answer
 * chips built from the same rounded-full shape. Spanning the sheet separates
 * the move-on control from the things you are choosing between, and gives it
 * the target a thumb wants on a phone.
 *
 * `py-3.5`, not the old `py-2.5`: a full-bleed bar at the old height reads as
 * a rule across the card rather than as something to press.
 */
function NextButton({ onClick, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-full bg-terracotta px-6 py-4 font-body text-[1.0625rem] font-bold tracking-[0.005em] text-paper transition-colors duration-300 hover:bg-rust"
    >
      {label}
      <span aria-hidden="true" className="transition-transform duration-300 group-hover:translate-x-1 group-focus-visible:translate-x-1">
        →
      </span>
    </button>
  )
}

/**
 * The foot of a question sheet: what is missing, then the way on.
 *
 * The error sits ABOVE the button rather than below it, because the button is
 * now full width and pinned to the bottom of the sheet — a line under it would
 * fall outside the card on the sheets where the content already reaches the
 * edge, and would put the explanation somewhere the eye has already left.
 *
 * `role="alert"` so it is spoken the moment it appears; `advance()` has
 * already moved focus to the question it is about, and the shared
 * `enquire-error` id is what the offending control points its
 * `aria-describedby` at.
 */
function StepFooter({ error, onNext, label }) {
  return (
    <div className="mt-8 flex flex-col gap-3">
      {error && (
        <p
          id="enquire-error"
          role="alert"
          className="text-[0.9375rem] leading-[1.6] text-rust"
        >
          {error}
        </p>
      )}
      <NextButton onClick={onNext} label={label} />
    </div>
  )
}

/**
 * The sheet the card is printed on: two stacked, slightly offset rectangles
 * whose edges are roughened by a shared feTurbulence + feDisplacementMap so
 * they read as torn watercolour paper rather than a crisp box. The whole layer
 * is cast in a soft, warm drop-shadow so the card lifts off the page. Static
 * (no animation) — cheap on mobile. Purely decorative, hidden from a11y.
 */
function DecklePaper({ id }) {
  const filterId = `deckle-${id}`
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0"
      style={{ filter: 'drop-shadow(0 18px 38px rgba(78,38,57,0.21))' }}
    >
      <svg className="h-full w-full" preserveAspectRatio="none">
        <defs>
          <filter id={filterId} x="-6%" y="-6%" width="112%" height="112%">
            <feTurbulence type="fractalNoise" baseFrequency="0.013" numOctaves="3" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="13" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
        {/* backing sheet, peeking out below/right — warm kraft, not grey */}
        <rect x="2%" y="2.6%" width="97%" height="97%" rx="3" fill="#E2DFE9" filter={`url(#${filterId})`} />
        {/* front sheet — the writing surface. A touch lighter and warmer than
            the page behind it, so the card reads as its own bright sheet of
            cotton laid on the table rather than a cold grey insert. */}
        <rect x="0.6%" y="0.4%" width="97.4%" height="97.4%" rx="3" fill="#FBF9F4" filter={`url(#${filterId})`} />
      </svg>
    </div>
  )
}

/**
 * Submit control shaped as a wax seal: the iridescent pressed-seal artwork,
 * cut out with a transparent centre so the card shows through the motif.
 * Decorative; the accessible name comes from the button + its visible label.
 */
function SealButton({ sending }) {
  return (
    <button
      type="submit"
      disabled={sending}
      aria-label="Send enquiry"
      className="group inline-flex w-fit items-center gap-4 outline-none disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className="relative h-20 w-20 shrink-0 transition-transform duration-200 ease-organic group-hover:translate-y-0.5 group-active:translate-y-1 group-focus-visible:ring-2 group-focus-visible:ring-terracotta group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-transparent">
        {/* While the post is in flight, the seal wears a turning hairline of
            the hero flow — the site's own "working" indicator instead of a
            generic spinner. Same separate-empty-layer setup as the planner's
            hour pills: `.gradient-frame`'s mask would hide the seal itself if
            the class sat on a wrapping element. Mounted only while sending so
            the per-frame repaint never runs ambiently. */}
        {sending && (
          <span
            aria-hidden="true"
            className="gradient-frame gradient-frame-live absolute inset-0 rounded-full p-[2px]"
          />
        )}
        <picture>
          <source srcSet={asset('assets/seal.webp')} type="image/webp" />
          <img
            src={asset('assets/seal.png')}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-contain"
            style={{
              filter:
                'sepia(0.15) saturate(1.05) drop-shadow(0 2.5px 3px rgba(126,40,72,0.25))',
            }}
          />
        </picture>

        {/* Oil-film iridescence — always faintly present on the seal,
            blooming brighter on hover as if it were tilted to the light. */}
        <span
          aria-hidden="true"
          // zoom-mute: a screen-blend bloom on the seal — same pinch-zoom
          // re-raster hazard as the multiply blobs above (see index.css).
          className="zoom-mute pointer-events-none absolute inset-[10%] rounded-full opacity-60 transition-opacity duration-300 group-hover:opacity-100"
          style={{
            background: [
              'radial-gradient(circle at 30% 20%, rgba(226,232,138,0.22) 0%, rgba(226,232,138,0) 44%)',
              'radial-gradient(circle at 72% 24%, rgba(176,74,118,0.18) 0%, rgba(176,74,118,0) 46%)',
              'radial-gradient(circle at 26% 76%, rgba(176,172,66,0.18) 0%, rgba(176,172,66,0) 50%)',
              'radial-gradient(circle at 76% 78%, rgba(232,155,99,0.16) 0%, rgba(232,155,99,0) 50%)',
              'radial-gradient(circle at 50% 55%, rgba(176,74,118,0.14) 0%, rgba(176,74,118,0) 56%)',
            ].join(', '),
            mixBlendMode: 'screen',
          }}
        />
      </span>
      <span className="font-sentient text-2xl tracking-[-0.02em] text-ink transition-colors group-hover:text-terracotta group-focus-visible:text-terracotta">
        {sending ? 'Sealing…' : 'Seal & send'}
        <span className="ml-2 inline-block transition-transform group-hover:translate-x-1 group-focus-visible:translate-x-1">→</span>
      </span>
    </button>
  )
}

function Field({ name, label, type = 'text', required, invalid = false, ...rest }) {
  return (
    <div className="flex flex-col">
      <label
        htmlFor={`f-${name}`}
        className="mb-2 font-body font-bold text-[0.8125rem] uppercase tracking-[0.1em] text-ink"
      >
        {label}
        {required && <span className="text-rust"> *</span>}
      </label>
      <input
        id={`f-${name}`}
        name={name}
        type={type}
        required={required}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? 'enquire-error' : undefined}
        className="border-b border-ink/30 bg-transparent py-2 text-ink outline-none transition-colors placeholder:text-ink-soft focus:border-terracotta focus-visible:shadow-[0_1.5px_0_0_theme(colors.terracotta)]"
        {...rest}
      />
    </div>
  )
}
