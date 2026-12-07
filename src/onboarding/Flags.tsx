import { useId } from "react";
import type { Locale } from "../i18n";

/*
 * Each language's flag, round (drawn here: Windows shows flag emojis as two
 * letters). Decorative: the button around it carries the language's name.
 */

function UnitedKingdom() {
  const id = useId();
  return (
    // The middle of the flag, where its crosses meet.
    <svg viewBox="15 0 30 30" className="size-full" aria-hidden>
      <clipPath id={id}>
        <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
      </clipPath>
      <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
      <path d="M0,0 L60,30 M60,0 L0,30" clipPath={`url(#${id})`} stroke="#C8102E" strokeWidth="4" />
      <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
      <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
    </svg>
  );
}

function France() {
  return (
    <svg viewBox="0 0 3 3" className="size-full" aria-hidden>
      <path d="M0,0 h1 v3 h-1 z" fill="#000091" />
      <path d="M1,0 h1 v3 h-1 z" fill="#fff" />
      <path d="M2,0 h1 v3 h-1 z" fill="#E1000F" />
    </svg>
  );
}

export const FLAGS: Record<Locale, () => React.JSX.Element> = { en: UnitedKingdom, fr: France };
