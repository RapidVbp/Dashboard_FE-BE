"use client"

import React from "react"
import Image from "next/image"
import logo from "../../public/images/logo.png"
import name from "../../public/images/name.png"

// The sign-in look shared by every page before login (login, forgot password,
// signup notice): blue gradient, sidebar texture, dotted world map with
// mosquito pings, and a frosted card holding the page's own content.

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

export default function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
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
          <h1 className="font-raleway text-3xl font-bold text-text-dark">{title}</h1>
          {subtitle && <p className="font-raleway text-sm text-gray-500 mt-1 mb-4">{subtitle}</p>}
          <p className="lg:hidden font-raleway text-sm font-medium text-text-dark mb-2">
            AI-powered mosquito surveillance based on acoustics
          </p>
          {children}
        </div>
      </div>
    </div>
  )
}
