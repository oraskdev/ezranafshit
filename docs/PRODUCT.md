# Product contract as built

Status: engineering documentation of the current build — professional reviews pending

This page describes what the application does today, taken from the code. Intent and background are
in [MASTER_BUILD](MASTER_BUILD.md); choices that depart from the brief are in [DECISIONS](DECISIONS.md).
Related: [SAFETY](SAFETY.md) · [ARCHITECTURE](ARCHITECTURE.md) · [API](API.md) · [VOICE](VOICE.md) ·
[COUNTRY_EXPANSION](COUNTRY_EXPANSION.md) · [LEGAL_REVIEW](LEGAL_REVIEW.md) · [RETENTION](RETENTION.md)

## 1. What it is

A free, Hebrew-first (right-to-left) AI listening service named עזרה נפשית / Ezra Nafshit
(`src/config/brand.ts`, the single place the name, domain and e-mail identity are set). A person can
talk or write to an AI system without an account, payment, name or phone number. The pilot is for
adults (18+) in Israel. Urgent help is open to everyone, everywhere, with no conditions.

It is not therapy, not a medical service, not a human operator and not a monitored rescue service.
The AI cannot call anyone, send anything, see a location or summon help.

## 2. First screen: three actions, one tap to start a call

The home page (`/`) renders the conversation surface in "hero" mode (`src/lib/conversation-page.tsx`,
`src/components/Conversation.tsx`):

| Action | Element | What happens |
|---|---|---|
| Start a call | one large round button (`.call-btn`, test id `gate-start`) | starts a voice session and asks for the microphone in the same tap |
| I prefer to write | link to `/chat` | opens the text gate; one more tap starts a text session with no microphone request |
| I need help now | link to `/help` | opens the help directory directly; no session, age check, budget check or JavaScript needed |

Directly under the call button the AI disclosure is shown in bold ("I am an AI system that listens
and talks with you. There is no human operator here and I cannot summon help on your behalf."),
followed by the line "Pressing the button confirms that I am 18 or older and that I understand this
is an AI and not a person." Pressing the button is therefore the 18+ self-declaration and the
acknowledgement of the disclosure: the client sends `adultConfirmed: true` and
`disclosureAccepted: true` with the start request and the server refuses a start without them. No
birth date is collected and there are no checkboxes. A collapsed "More options" block holds the
provider-processing notice, privacy link, country, listening style, voice, speed and the under-18
pointer. This wording and the one-tap consent pattern have not had legal review
([LEGAL_REVIEW](LEGAL_REVIEW.md)).

When voice is switched off the same button starts a written conversation instead.

## 3. Routes

| Route | Purpose | Notes |
|---|---|---|
| `/` | home: call button, write, help | conversation runs in place after the tap |
| `/talk`, `/chat` | voice-first / text-first conversation | same component; one session can switch between speaking and writing |
| `/help` | urgent help directory for the selected country | server-rendered; works without JavaScript and cookies; cached for offline use |
| `/exit` | neutral calendar page shown after quick exit | no brand, icon, manifest or metadata |
| `/settings` | language, theme, text size, motion, country, voice preview, optional account | account create / sign in / export / delete |
| `/memory` | saved private notes (account + consent) | add, edit, delete one, revoke consent (deletes all) |
| `/contacts`, `/contacts/verify` | trusted contacts and the confirmation link a contact receives | e-mail only; off by default (`FLAG_MESSAGING`) |
| `/resources`, `/resources/[locale]/[slug]` | resource-centre articles | Hebrew drafts; only `published` articles are public in production |
| `/privacy`, `/about`, `/accessibility` | static pages | reviewed copy exists in he and en; other locales fall back, marked |
| `/transparency` | public aggregate counts and funding | unavailable figures are shown as unavailable |
| `/donate`, `/donate/sandbox/[ref]` | donation form and sandbox checkout | payments off by default; live charging off |
| `/offline` | fallback page when offline | links to `/help` |
| `/admin/**` | Hebrew admin console | see [ADMIN](ADMIN.md) |

## 4. Guest and optional account

- **Guest (default).** A session exists only in the browser tab and in the volatile session store.
  The conversation is not written to the database, logs, URLs or any browser storage. Refresh,
  closing the tab, "End", expiry or quick exit make it unrecoverable.
- **Optional account.** Created only by an explicit button in Settings (the request must carry
  `explicit: true`). It has no name, e-mail or phone: the only identifier is a 24-character recovery
  code shown once and stored as a scrypt hash. Losing the code loses the account; there is no reset.
  An account unlocks saved notes and trusted contacts, each behind its own revocable consent
  (`memory`, `contacts`, `location_share`). An account does not store conversations either.
- Export (`my-data.json`) and deletion are self-service. Deletion is a hard delete with cascades.

## 5. Listening styles, voices, languages

| Setting | Values | Status |
|---|---|---|
| Listening style | `listening` (default), `practical`, `grief`, `loneliness`, `stress` | one prompt block each (`src/conversation/prompts.ts`); prompt v1 is a draft pending clinical review |
| Voice | `warm_feminine`, `calm_masculine`, `young_adult`, `mature` | mapped to provider voices `coral`, `ash`, `alloy`, `sage` unless `OPENAI_TTS_VOICES` overrides; the mapping is provisional and has had no native-speaker listening review |
| Speed | 0.7–1.5 | clamped on the server |
| Language | he (source), en (author-reviewed), ar and ru (machine drafts) | `availableLocales` hides ar and ru in production until a native reviewer changes their status in `src/i18n/index.ts` |

The interface language and the country are independent. The model is told to answer in the language
the person writes in. Reviewed (non-generated) responses follow the dominant script of the message
when it is Hebrew, Arabic, Russian or English, otherwise the interface language; this means the
Arabic and Russian machine-draft crisis texts can be shown in production even while those interface
languages are hidden ([SAFETY](SAFETY.md) §11).

## 6. What the service never claims

Enforced in the prompt and again by output screening on every sentence ([SAFETY](SAFETY.md)): being
human or a professional, therapy, love or exclusivity, diagnoses, medication advice, having called or
alerted anyone, confirming persecutory beliefs, discouraging human help, method details, promises of
confidentiality, unlimited availability or outcomes, and any phone number that is not in the approved
directory. A dialer link is described as opening the dialer, never as a connected call.

## 7. Minors

The service does not verify age. If a message says the person is under 18 (lexicon `MINOR_PATTERNS`),
the session is flagged for its remaining lifetime: every later reply is the reviewed
`minor_transition` text, the help panel switches to age-appropriate entries, and open-ended
generation stops. Urgent routing still takes priority over the transition. `/help#under-18` lists
age-appropriate entries without any conversation. A dedicated service for minors is not built.

## 8. Quick exit

A header button on every page, and Shift+Escape or a double Escape. It stops microphone tracks and
playback, aborts in-flight requests, ends the session on the server (destroying the context key),
clears the visible conversation, blanks the title and replaces the current history entry with
`/exit`. Limits: browser history before that page is not erased (the help page says so and points to
the browser's own history settings), display-preference cookies remain, and nothing can hide a
screen that was already seen.

## 9. Session expiry

| Limit | Default | Behaviour |
|---|---|---|
| Inactivity | 30 minutes (`GUEST_INACTIVITY_MINUTES`) | a warning with a "stay" button appears in the last 5 minutes; "stay" calls `/api/session/extend` |
| Hard cap | 180 minutes (`GUEST_MAX_SESSION_MINUTES`) | cannot be extended; the next request returns `401` and the tab shows "closed and deleted" |
| Tab hidden / device locked (voice) | — | listening and playback pause; the session is kept |
| Tab closed / navigated away | — | the tab asks the server to end the session immediately |

## 10. PWA and offline behaviour

`public/sw.js` caches only `/help`, `/offline` and static assets. Private routes and every `/api/`
response are never read from or written to the cache; a failed navigation to a private route shows
the cached offline page, which links to help. The cached help page shows each entry's verification
date. The root layout links `/manifest.webmanifest`, but no manifest file or route exists in the
tree at the time of writing, so the app is not installable yet even though icons are present.

## 11. Accessibility features in the build

Skip link, visible focus outline, labelled controls, live regions for the conversation log and voice
state, 3 rem (48 px at the default size) minimum control height, light / dark / high-contrast themes, three text sizes, reduced
motion (system setting or explicit), RTL for he and ar, a typed alternative in voice mode, and a
manual "send" control so a person does not depend on silence detection. Automated checks are listed
in [TESTS](TESTS.md); no assistive-technology or physical-device testing has been done.

## 12. Not built yet

- Human handoff and any emergency-service integration (`disabledHandoff` always throws).
- SMS, WhatsApp or push channels; trusted contacts are e-mail only.
- A service for minors; age verification.
- Reviewed Arabic and Russian; native review of the Hebrew crisis texts; reviewed voices.
- Any country other than Israel (seven packs are `planned` with no entries).
- Live payments, receipts, tax handling.
- The web app manifest (see section 10); native apps.
- Production deployment: the blueprint defines private staging only ([DEPLOYMENT](DEPLOYMENT.md)).
