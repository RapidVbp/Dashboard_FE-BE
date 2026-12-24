"use client"

import React, { useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Eye, EyeOff, Lock, Mail } from "lucide-react"
import OtpInput from "@/components/auth/OtpInput"
import logo from "../../public/images/logo.png"
import name from "../../public/images/name.png"
import { useLogin, useVerifyTwoFactor } from "@/hooks/authentication"
import { resendTwoFactor } from "@/actions/authentication/authenticationMutation"
import { useAuthStore } from "@/store/authStore"

const MOSQUITOES = [
  { left: "25%", top: "28%", rotate: "35deg" }, // North America
  { left: "32%", top: "18%", rotate: "-30deg" },
  { left: "27%", top: "46%", rotate: "70deg" },
  { left: "36%", top: "64%", rotate: "-20deg" }, // South America
  { left: "35%", top: "84%", rotate: "40deg" },
  { left: "49%", top: "16%", rotate: "-40deg" }, // Europe
  { left: "53%", top: "55%", rotate: "60deg" }, // Africa
  { left: "51%", top: "75%", rotate: "-55deg" },
  { left: "58%", top: "40%", rotate: "20deg" }, // Middle East
  { left: "67%", top: "13%", rotate: "-15deg" }, // Russia
  { left: "70%", top: "34%", rotate: "50deg" }, // China
  { left: "64%", top: "50%", rotate: "-35deg" }, // India
  { left: "76%", top: "82%", rotate: "25deg" }, // Australia
]

// Dark-blue mosquitoes drawn on the card itself, in its empty spaces (card-relative, so they never hide under inputs).
const CARD_MOSQUITOES = [
  { style: { top: "5%", right: "9%" }, rotate: "-30deg" },
  { style: { top: "22%", right: "26%" }, rotate: "40deg" },
  { style: { top: "57%", left: "14%" }, rotate: "-60deg" },
]

/** Top-down mosquito (head up); colour follows currentColor (set with a text-* class). */
function Mosquito({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className={className} style={style}>
      {/* wings: narrow, translucent, swept back */}
      <g fill="currentColor" fillOpacity=".18" strokeWidth=".8" strokeOpacity=".7">
        <ellipse cx="50" cy="56" rx="4.5" ry="19" transform="rotate(24 50 37)" />
        <ellipse cx="50" cy="56" rx="4.5" ry="19" transform="rotate(-24 50 37)" />
      </g>
      {/* legs: long, jointed */}
      <g strokeWidth="1.3">
        <path d="M47 31 36 23 25 5M53 31l11-8 11-18" />
        <path d="M46 35 30 39 9 47M54 35l16 4 21 8" />
        <path d="M47 39 37 57 24 95M53 39l10 18 13 38" />
      </g>
      {/* proboscis + antennae */}
      <path d="M50 22V7M48.5 22 43 12M51.5 22 57 12" strokeWidth="1" />
      {/* body */}
      <g fill="currentColor" stroke="none">
        <circle cx="50" cy="25" r="3" />
        <ellipse cx="50" cy="33" rx="4.5" ry="5.5" />
        <path d="M50 38c3 0 3.4 4 3.4 12S52 74 50 79c-2-5-3.4-21-3.4-29S47 38 50 38Z" />
      </g>
      {/* abdomen banding */}
      <path d="M47.2 46h5.6M47.2 52h5.6M47.6 58h4.8M48.2 64h3.6M48.8 70h2.4" stroke="#1565C0" strokeOpacity=".45" strokeWidth=".9" />
    </svg>
  )
}

export default function LoginPage() {
  const router = useRouter()
  const enterGuestMode = useAuthStore((s) => s.enterGuestMode)
  const { mutate: login, isPending, isError, error } = useLogin()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)
  // 2FA step (FR-4): set when login returns a challenge instead of tokens.
  // Deliberately component state, never the persisted auth store — a
  // half-authenticated challenge must not survive a refresh.
  const [challengeToken, setChallengeToken] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [notice, setNotice] = useState<string | null>(null)
  const verify2fa = useVerifyTwoFactor()
  const [resending, setResending] = useState(false)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError(null)
    login(
      { email, password },
      {
        onSuccess: (data) => {
          if (data.success) {
            router.push("/")
          } else if ("two_factor_required" in data && data.two_factor_required) {
            setChallengeToken(data.two_factor_token)
            setNotice(data.message)
            setCode("")
          } else if ("error" in data) {
            setLoginError(data.error)
          }
        },
        onError: () => {
          setLoginError("Something went wrong. Please try again.")
        },
      }
    )
  }

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError(null)
    if (!challengeToken || !/^\d{6}$/.test(code)) {
      setLoginError("Enter the 6-digit code from your email.")
      return
    }
    verify2fa.mutate(
      { two_factor_token: challengeToken, code },
      {
        onSuccess: (data) => {
          if (data.success) router.push("/")
          else setLoginError(data.error)
        },
        onError: () => setLoginError("Something went wrong. Please try again."),
      }
    )
  }

  const handleResend = async () => {
    if (!challengeToken) return
    setResending(true)
    setLoginError(null)
    const res = await resendTwoFactor(challengeToken)
    setResending(false)
    setNotice(res.message)
    if (!res.success) setLoginError(res.message)
  }

  const backToLogin = () => {
    setChallengeToken(null)
    setCode("")
    setNotice(null)
    setLoginError(null)
  }

  return (
    <div
      className="relative w-full min-h-dvh overflow-hidden flex flex-row"
      style={{ background: "linear-gradient(135deg, #1a4a80 0%, #1565C0 50%, #2196F3 100%)" }}
    >
      {/* Same pattern overlay as the sidebar, so login and dashboard share a texture. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-35 mix-blend-overlay"
        style={{ backgroundImage: "url('/images/sidebarpattern.png')", backgroundSize: "320px auto" }}
      />
      {/* Dotted world map (Figma "Perspective Dotted World Map") spanning the whole page.
          Recolour via the bg-* class below; the SVG is only used as a mask. */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[78%] lg:top-1/2 -translate-x-1/2 -translate-y-1/2 w-[200vw] lg:w-[150vw] aspect-[2423/551]"
      >
        <div
          className="absolute inset-0 bg-white/40"
          style={{
            maskImage: "url('/images/world-dots.svg')",
            WebkitMaskImage: "url('/images/world-dots.svg')",
            maskSize: "100% 100%",
            WebkitMaskSize: "100% 100%",
            maskRepeat: "no-repeat",
            WebkitMaskRepeat: "no-repeat",
          }}
        />
        {/* Positions are % of the map box, so they stay on their continents at any size. */}
        {MOSQUITOES.map((m, i) => (
          <span key={m.left} className="absolute w-4 sm:w-5 lg:w-6 aspect-square" style={{ left: m.left, top: m.top }}>
            {/* detection ping */}
            <span
              className="absolute inset-[-40%] rounded-full border border-white/70 bg-white/10 motion-safe:animate-ping"
              style={{ animationDuration: "2.4s", animationDelay: `${(i * 0.37) % 2.4}s` }}
            />
            <Mosquito className="relative w-full text-white drop-shadow-sm" style={{ rotate: m.rotate }} />
          </span>
        ))}
      </div>

      <div className="absolute top-6 left-6 sm:left-12 z-10 flex flex-row gap-2 items-center">
        <Image src={logo} alt="" width={40} height={32} className="invert brightness-0 h-auto" />
        <div className="flex flex-col gap-1">
          <Image src={name} alt="RAPiD-VBP" width={160} height={22} className="invert brightness-0 w-32 sm:w-40 h-auto" />
          <span className="font-raleway text-xs sm:text-sm text-white/80">Public Health Intelligence</span>
        </div>
      </div>

      <div className="hidden lg:flex lg:w-[55%] relative flex-col justify-end p-12">
        <p className="font-raleway text-xl xl:text-2xl 2xl:text-3xl font-semibold leading-snug text-white max-w-md 2xl:max-w-xl border-l-2 border-white/40 pl-5">
          AI-powered mosquito surveillance based on acoustics
        </p>
      </div>

      <div className="relative w-full lg:w-[45%] min-h-dvh flex justify-center items-center px-6 pt-24 pb-10">
        <div className="w-full max-w-md 2xl:max-w-lg relative flex flex-col bg-white/75 backdrop-blur-[2px] rounded-2xl shadow-2xl shadow-black/20 border border-white/60 ring-1 ring-black/5 p-6 sm:p-8">
          {CARD_MOSQUITOES.map((m, i) => (
            <span key={i} aria-hidden className={`pointer-events-none absolute w-5 sm:w-6 aspect-square ${i > 0 ? "hidden lg:block" : ""}`} style={m.style}>
              <span
                className="absolute inset-[-40%] rounded-full border border-[#1a4a80]/40 bg-[#1a4a80]/5 motion-safe:animate-ping"
                style={{ animationDuration: "2.4s", animationDelay: `${0.5 + i * 0.7}s` }}
              />
              <Mosquito className="relative w-full text-[#1a4a80]/70" style={{ rotate: m.rotate }} />
            </span>
          ))}
          <h1 className="font-raleway text-3xl font-bold text-text-dark">Sign in</h1>
          <p className="font-raleway text-sm text-gray-500 mt-1 mb-4">Access your surveillance workspace.</p>
          <p className="lg:hidden font-raleway text-sm font-medium text-text-dark mb-4">
            AI-powered mosquito surveillance based on acoustics
          </p>


{(loginError || isError) && (
        <div
          id="alert-border-2"
          className="flex sm:items-center p-4 mb-4 text-sm border-t-4  bg-[#fef2f2] text-[#991b1b] border-[#fecaca]"
          role="alert"
        >
          <svg className="w-4 h-4 shrink-0 mt-0.5 md:mt-0 text-[#991b1b]" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 11h2v5m-2 0h4m-2.592-8.5h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"/></svg>
          <span className="sr-only">Info</span>
          <div className="ms-2 text-sm flex-1">
            {loginError ?? (error instanceof Error ? error.message : "Login failed. Please try again.")}
          </div>
          <button
            type="button"
            className="ms-auto -mx-1.5 -my-1.5 rounded p-1.5 inline-flex items-center justify-center h-8 w-8 shrink-0 bg-[#fef2f2] text-[#991b1b] hover:bg-[#fecaca] focus:ring-2 focus:ring-[#f87171] focus:outline-none"
            onClick={() => setLoginError(null)}
            aria-label="Close"
          >
            <span className="sr-only">Close</span>
            <svg className="w-4 h-4" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18 17.94 6M18 18 6.06 6"/></svg>
          </button>
        </div>
      )}
          {challengeToken ? (
          <form onSubmit={handleVerify} className="flex flex-col gap-4 font-raleway mt-4">
            {notice && (
              <div className="rounded-md bg-blue-50 border border-blue-200 text-blue-700 text-sm px-3 py-2.5">
                {notice}
              </div>
            )}
            <div>
              <span className="text-dark text-sm mb-2 font-medium block">
                Verification code
              </span>
              <OtpInput
                value={code}
                onChange={setCode}
                autoFocus
                disabled={verify2fa.isPending}
              />
              <p className="text-xs text-gray-500 mt-2">
                We emailed a 6-digit code to <span className="font-medium">{email}</span>. It expires in 10 minutes.
              </p>
            </div>
            <button
              type="submit"
              disabled={verify2fa.isPending || code.length !== 6}
              className="w-full py-2.5 px-3 flex items-center justify-center bg-linear-to-r from-secondary to-primary font-semibold text-white text-sm rounded-md disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {verify2fa.isPending ? <div className="spinner1"></div> : "Verify & sign in"}
            </button>
            <div className="flex items-center justify-between text-sm">
              <button type="button" onClick={handleResend} disabled={resending}
                      className="text-primary font-medium hover:underline disabled:opacity-50">
                {resending ? "Sending…" : "Resend code"}
              </button>
              <button type="button" onClick={backToLogin}
                      className="text-gray-500 hover:underline">
                Use a different account
              </button>
            </div>
          </form>
          ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4 font-raleway mt-4">
            <div>
              <label htmlFor="email" className="text-dark text-sm mb-2 font-medium block">
                Email address
              </label>
              <div className="relative">
              <Mail aria-hidden strokeWidth={1.5} size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="email"
                id="email"
                placeholder="Enter your email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full py-2.5 pl-10 pr-3 bg-white border border-gray focus:ring-0 placeholder:text-sm text-sm focus:border-primary focus:outline-none rounded-md"
              />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="text-dark text-sm mb-2 font-medium block">
                Password
              </label>
              <div className="relative">
                <Lock aria-hidden strokeWidth={1.5} size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                <input
                  type={showPassword ? "text" : "password"}
                  id="password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full py-2.5 pl-10 pr-10 bg-white border border-gray focus:ring-0 placeholder:text-sm text-sm focus:border-primary focus:outline-none rounded-md"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute inset-y-0 right-1 flex items-center px-2 text-gray-500 hover:text-gray-700"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff strokeWidth={1.5} size={18} />
                  ) : (
                    <Eye strokeWidth={1.5} size={18} />
                  )}
                </button>
              </div>
              <div className="mt-2 flex justify-end">
                <Link href="/forgot-password" className="text-secondary hover:underline text-sm font-medium">
                  Forgot password?
                </Link>
              </div>
            </div>

            <div className="mt-2 w-full">
              <button
                type="submit"
                disabled={isPending}
                className="w-full py-2.5 px-3 flex items-center justify-center gap-5 bg-linear-to-r from-secondary to-primary font-semibold text-white text-sm rounded-md disabled:opacity-70 disabled:cursor-not-allowed"
              >

{
    isPending ? (
    
        <div className="spinner1"></div>

    ) : (
        <div className="ml-2">
            {isPending ? "Signing in..." : "Sign in"}
        </div>
    )
}
              </button>
            </div>
          </form>
          )}

          {/* Explore without an account: read-only access to public data. */}
          <div className="mt-4 w-full font-raleway flex items-center gap-3">
            <div className="h-px flex-1 bg-gray-300" />
            <span className="text-xs text-gray-400 font-medium">or</span>
            <div className="h-px flex-1 bg-gray-300" />
          </div>
          <button
            type="button"
            onClick={() => {
              enterGuestMode()
              router.push("/")
            }}
            className="mt-4 w-full py-2.5 px-3 font-raleway border border-primary text-primary font-semibold text-sm rounded-md hover:bg-primary/5 transition-colors"
          >
            Continue as guest
          </button>
          <p className="mt-2 text-center font-raleway text-xs text-gray-500">
            Read-only public access
          </p>
        </div>
      </div>

    </div>
  )
}
